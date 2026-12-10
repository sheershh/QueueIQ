"""Write everything `engine.core.Engine` needs, from the full service (decisions D-062).

    python -m queueiq.engine.export [out_dir]      (or `make engine`)

Output (default build/engine/):
    forest_operational/, forest_withdrawn/   the two forests as arrays (engine/forest.py)
    background.npy        the 64 explanation background rows, preprocessed
    spec.json             preprocessing spec, explanation groups as column indices, grid,
                          headline/target definitions, counties per state, input limits
    places.json           congestion features of every (ISO, state, county) a user can pick,
                          computed by the service's own project_features (same code as training)
    meta.json, options.json, context.json, crowding.json   what the service already serves

Every value is copied or computed by the existing code; nothing is re-derived by hand.
"""

import json
import math
import sys
import time
from pathlib import Path

import numpy as np

from queueiq.engine import OUT_DIR
from queueiq.engine.forest import CompactForest
from queueiq.explain.deploy import PERCENTILE_TARGETS
from queueiq.explain.groups import GROUPS, TARGETS
from queueiq.models.base import GRID
from queueiq.models.preprocess import CATEGORICAL, OTHER
from queueiq.service.inputs import FUELS, MIN_STATE_ROWS, UNKNOWN_COUNTY, ProjectInput
from queueiq.service.predict import EVALUATED_MONTHS, HEADLINES, QUEUE_MONTHS, Service

CONGESTION = [
    c for g in ("county congestion", "state congestion", "state momentum") for c in GROUPS[g]
]


def _clean(v):
    """JSON-safe scalar: NaN -> None, numpy -> Python."""
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    v = float(v)
    return None if math.isnan(v) else v


def group_columns(columns: list[str], prep) -> dict[str, list[int]]:
    """Preprocessed column indices of each explanation group. Every column belongs to exactly
    one group, so swapping a group's columns equals swapping its raw features."""
    index = {c: i for i, c in enumerate(columns)}
    out = {}
    for g, raw in GROUPS.items():
        cols = []
        for r in raw:
            if r in CATEGORICAL:
                cols += [index[f"{r}={lv}"] for lv in prep.levels_[r] if f"{r}={lv}" in index]
            else:
                cols += [index[n] for n in (r, f"{r}_missing") if n in index]
        out[g] = sorted(cols)
    used = sorted(i for v in out.values() for i in v)
    if used != list(range(len(columns))):
        raise ValueError("explanation groups do not cover every model column exactly once")
    return out


def places(svc: Service) -> dict[str, dict]:
    """Congestion features for every (ISO, state, county key) the options offer, plus the
    'unknown' county. Uses Service.features, i.e. the training feature pipeline."""
    out = {}
    for iso, states in svc.options.states.items():
        for state in states:
            keys = [c.key for c in svc.options.counties.get(state, [])] + [UNKNOWN_COUNTY]
            for key in keys:
                p = ProjectInput(iso=iso, state=state, county=key, fuel="solar", capacity_mw=100)
                row = svc.features(p).iloc[0]
                out[f"{iso}|{state}|{key}"] = {c: _clean(row[c]) for c in CONGESTION}
    return out


def fuel_groups(svc: Service) -> dict[str, str]:
    iso = next(i for i, s in svc.options.states.items() if s)
    state = svc.options.states[iso][0]
    out = {}
    for fuel in FUELS:
        row = svc.features(ProjectInput(iso=iso, state=state, fuel=fuel, capacity_mw=100)).iloc[0]
        out[fuel] = str(row["fuel_group"])
    return out


def build_spec(svc: Service) -> dict:
    model = svc.deployment.model
    prep = model.prep_
    opts = svc.options
    return {
        "columns": list(prep.columns_),
        "preprocess": {
            "numeric": list(prep.numeric),
            "binary": list(prep.binary),
            "categorical": list(CATEGORICAL),
            "medians": {c: float(prep.medians_[c]) for c in prep.numeric},
            "with_missing": list(prep.with_missing_),
            "levels": {c: list(v) for c, v in prep.levels_.items()},
            "states": sorted(prep.states_),
            "other": OTHER,
        },
        "group_columns": group_columns(list(prep.columns_), prep),
        "grid": [int(m) for m in GRID],
        "headlines": [list(h) for h in HEADLINES],
        "queue_months": QUEUE_MONTHS,
        "evaluated_months": EVALUATED_MONTHS,
        "targets": {t: list(v) for t, v in TARGETS.items()},
        "percentile_targets": {t: list(v) for t, v in PERCENTILE_TARGETS.items()},
        "fuel_group": fuel_groups(svc),
        "unknown_county": UNKNOWN_COUNTY,
        "min_state_rows": MIN_STATE_ROWS,
        "capacity_max": opts.capacity_max,
        "largest_state": opts.largest_state,
        "state_isos": opts.state_isos,
        "counties": {
            s: [{"key": c.key, "name": c.name, "requests": c.requests} for c in v]
            for s, v in opts.counties.items()
        },
    }


def export(svc: Service, out: Path = OUT_DIR) -> dict:
    """Write the engine files for `svc` into `out`; returns sizes and timings."""
    start = time.perf_counter()
    out.mkdir(parents=True, exist_ok=True)
    model = svc.deployment.model
    for k, code in (("operational", 1), ("withdrawn", 2)):
        CompactForest.from_sksurv(model.forests_[code], GRID).save(out / f"forest_{k}")
    np.save(out / "background.npy", model.prep_.transform(svc.deployment.background).to_numpy())
    spec = build_spec(svc)
    crowd = svc.crowding().reset_index()
    files = {
        "spec.json": spec,
        "places.json": places(svc),
        "meta.json": svc.meta,
        "options.json": svc.options.as_dict(),
        "context.json": svc.context(),
        "crowding.json": [
            {k: (_clean(v) if not isinstance(v, str) else v) for k, v in r.items()}
            for r in crowd.to_dict("records")
        ],
    }
    for name, data in files.items():
        (out / name).write_text(json.dumps(data, separators=(",", ":")) + "\n")
    size = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    return {"folder": str(out), "bytes": size, "seconds": round(time.perf_counter() - start, 1)}


def main(argv: list[str]) -> None:
    out = Path(argv[1]) if len(argv) > 1 else OUT_DIR
    info = export(Service.load(), out)
    print(f"Wrote {info['folder']}: {info['bytes'] / 1e6:.1f} MB in {info['seconds']} s")


if __name__ == "__main__":
    main(sys.argv)
