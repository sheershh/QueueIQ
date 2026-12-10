"""The numpy engine gives the same answers as the full service (decisions D-062).

Synthetic tests run everywhere (a small forest fitted on synthetic entries, exported to a temp
folder). The real-model test runs only where models/ and build/engine/ exist (`make engine`).
"""

import math

import numpy as np
import pandas as pd
import pytest

from queueiq import config
from queueiq.engine import OUT_DIR
from queueiq.engine.core import Engine
from queueiq.engine.export import export
from queueiq.engine.forest import CompactForest
from queueiq.models.base import GRID
from queueiq.models.combine import step_on_grid
from queueiq.models.data import MODEL_FEATURES
from queueiq.service.inputs import UNKNOWN_COUNTY, InputError, ProjectInput
from tests.service_data import synthetic_service

TOL = 1e-6  # leaf hazards are stored as float32 (absolute, or relative for 0-100 scales)


@pytest.fixture(scope="module")
def pair(tmp_path_factory):
    svc = synthetic_service()
    out = tmp_path_factory.mktemp("engine")
    export(svc, out)
    return svc, Engine(out)


def sample_inputs(svc, n: int, seed: int = 0) -> list[ProjectInput]:
    """Valid projects across ISOs, states, counties (incl. assumed and unknown), fuels, sizes."""
    rng = np.random.default_rng(seed)
    opts = svc.options
    pairs = [(iso, s) for iso, states in opts.states.items() for s in states]
    out = []
    for i in range(n):
        iso, state = pairs[rng.integers(len(pairs))]
        keys = [c.key for c in opts.counties.get(state, [])] + [UNKNOWN_COUNTY, None]
        out.append(
            ProjectInput(
                name=f"P{i}",
                iso=iso,
                state=state,
                county=keys[rng.integers(len(keys))],
                fuel=str(rng.choice(["solar", "wind", "battery", "gas", "other"])),
                capacity_mw=float(np.round(np.exp(rng.uniform(0, np.log(opts.capacity_max))), 1)),
                storage=bool(rng.random() < 0.4),
            )
        )
    return out


def assert_close(a, b, path="$"):
    """Same JSON-like structure; floats within TOL, everything else equal."""
    if isinstance(a, dict):
        assert isinstance(b, dict) and a.keys() == b.keys(), path
        for k in a:
            assert_close(a[k], b[k], f"{path}.{k}")
    elif isinstance(a, (list, tuple)):
        assert isinstance(b, (list, tuple)) and len(a) == len(b), path
        for i, (x, y) in enumerate(zip(a, b, strict=True)):
            assert_close(x, y, f"{path}[{i}]")
    elif isinstance(a, float) or isinstance(b, float):
        assert math.isclose(a, b, rel_tol=TOL, abs_tol=TOL) or (math.isnan(a) and math.isnan(b)), (
            path,
            a,
            b,
        )
    else:
        assert a == b, (path, a, b)


def test_compact_forest_matches_sksurv(pair):
    svc, eng = pair
    model = svc.deployment.model
    rows = [svc.deployment.background, *[svc.features(p) for p in sample_inputs(svc, 30)]]
    X = model.prep_.transform(pd.concat(rows, ignore_index=True)).to_numpy()
    for code in (1, 2):
        forest = model.forests_[code]
        want = step_on_grid(
            forest.unique_times_,
            forest.predict_cumulative_hazard_function(X, return_array=True),
            GRID.astype(float),
        )
        got = CompactForest.from_sksurv(forest, GRID).cumulative_hazard(X)
        assert np.abs(got - want).max() < TOL


def test_raw_features_and_transform_match(pair):
    svc, eng = pair
    prep = svc.deployment.model.prep_
    for p in sample_inputs(svc, 40):
        want = svc.features(p)
        got = eng.raw_features(eng_input(p))
        for c in MODEL_FEATURES:
            if c == "queue_year":
                continue
            w, g = want[c].iloc[0], got[c]
            if isinstance(g, str):
                assert str(w) == g, c
            else:
                assert math.isclose(float(w), float(g), abs_tol=1e-12) or (
                    math.isnan(float(w)) and math.isnan(float(g))
                ), c
        assert np.allclose(prep.transform(want).to_numpy()[0], eng.transform(got), atol=1e-12)


def eng_input(p: ProjectInput) -> dict:
    return p.model_dump()


def test_predict_and_compare_match(pair):
    svc, eng = pair
    ps = sample_inputs(svc, 25, seed=1)
    for p in ps:
        assert_close(svc.predict(p), eng.predict(eng_input(p)))
    assert_close(svc.compare(ps[:5]), eng.compare([eng_input(p) for p in ps[:5]]))


def test_explain_matches(pair):
    svc, eng = pair
    for p in sample_inputs(svc, 8, seed=2):
        assert_close(svc.explain(p), eng.explain(eng_input(p)))


def test_percentiles_and_history_match(pair):
    svc, eng = pair
    for p in sample_inputs(svc, 15, seed=3):
        assert_close(svc.percentiles(p), eng.percentiles(eng_input(p)))
        assert_close(svc.comparable(p), eng.comparable(eng_input(p)))


def test_static_answers_match(pair):
    svc, eng = pair
    assert_close(svc.options.as_dict(), eng.options())
    assert_close(svc.context(), eng.context())
    assert len(eng.crowding()) == len(svc.crowding())


@pytest.mark.parametrize(
    "change",
    [
        {"state": "IL"},  # offered for MISO, not PJM
        {"county": "99999"},
        {"capacity_mw": 1e6},
        {"state": "IL", "capacity_mw": 1e6},
    ],
)
def test_input_problems_match(pair, change):
    svc, eng = pair
    p = ProjectInput(**{"iso": "PJM", "state": "VA", "fuel": "solar", "capacity_mw": 100, **change})
    with pytest.raises(InputError) as want:
        svc.predict(p)
    with pytest.raises(InputError) as got:
        eng.predict(eng_input(p))
    assert got.value.problems == want.value.problems
    assert not hasattr(eng, "hist")  # the engine never needs the queue data


@pytest.mark.skipif(
    not (config.PROJECT_ROOT / "models" / "deploy_primary.joblib").exists()
    or not (OUT_DIR / "spec.json").exists(),
    reason="needs the deployed model and `make engine`",
)
def test_real_engine_matches_deployed_service():
    from queueiq.service.predict import Service

    svc, eng = Service.load(), Engine(OUT_DIR)
    ps = sample_inputs(svc, 30, seed=4)
    for p in ps:
        assert_close(svc.predict(p), eng.predict(eng_input(p)))
        assert_close(svc.percentiles(p), eng.percentiles(eng_input(p)))
    for p in ps[:3]:
        assert_close(svc.explain(p), eng.explain(eng_input(p)))


def test_coalition_walk_matches_scoring_every_mixed_row(pair):
    """CompactForest.coalition_hazard equals scoring all 2^groups x background rows directly."""
    svc, eng = pair
    B, n = eng.background, len(eng.groups)
    coalitions = np.arange(2**n)
    for p in sample_inputs(svc, 6, seed=5):
        z = eng.transform(eng.raw_features(eng_input(p)))
        frame = np.repeat(B[None], len(coalitions), axis=0)
        for g, cols in enumerate(eng.spec["group_columns"][name] for name in eng.groups):
            use = np.flatnonzero((coalitions >> g) & 1)
            frame[np.ix_(use, np.arange(len(B)), cols)] = z[cols]
        for f in eng.forests.values():
            want = f.cumulative_hazard(frame.reshape(-1, B.shape[1]), months=60)
            got = f.coalition_hazard(z, B, eng.column_group, n, 60).reshape(-1, 60)
            assert np.abs(got - want).max() < 1e-12
