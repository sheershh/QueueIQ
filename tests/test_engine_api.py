"""The serverless API (engine/api.py) answers like the original API (api/main.py) (D-063)."""

import pytest
from fastapi.testclient import TestClient

from queueiq.api import main as old_api
from queueiq.engine.api import CACHE, PREFIX, create_app
from queueiq.engine.export import export
from tests.service_data import synthetic_service
from tests.test_engine import assert_close

PROJECT = {"iso": "PJM", "state": "VA", "fuel": "solar", "capacity_mw": 120, "storage": True}
QUERY = {**PROJECT, "storage": "true"}


@pytest.fixture(scope="module")
def clients(tmp_path_factory):
    svc = synthetic_service()
    out = tmp_path_factory.mktemp("engine")
    export(svc, out)
    old_api.set_service(svc)
    with TestClient(old_api.app) as old, TestClient(create_app(out)) as new:
        yield old, new
    old_api.set_service(None)


def test_static_endpoints_match_and_are_cacheable(clients):
    old, new = clients
    for name in ("options", "context"):
        r = new.get(f"{PREFIX}/{name}")
        assert r.status_code == 200 and r.headers["cache-control"] == CACHE
        assert_close(old.get(f"/{name}").json(), r.json())
    h = new.get(f"{PREFIX}/health")
    assert h.headers["cache-control"] == "no-store"
    assert {
        k: v for k, v in h.json().items() if k not in ("engine", "build", "load_seconds")
    } == old.get("/health").json()
    assert new.get(f"{PREFIX}/crowding").status_code == 200


def test_get_and_post_predict_match_old_api(clients):
    old, new = clients
    want = old.post("/predict", json=PROJECT, params={"explain": "true"}).json()
    got_post = new.post(f"{PREFIX}/predict", json=PROJECT, params={"explain": "true"})
    assert got_post.status_code == 200 and "cache-control" not in got_post.headers
    assert_close(want, got_post.json())
    got_get = new.get(f"{PREFIX}/predict", params=QUERY)
    assert got_get.headers["cache-control"] == CACHE and "server-timing" in got_get.headers
    assert_close({k: v for k, v in want.items() if k != "explanation"}, got_get.json())
    assert_close(want["explanation"], new.get(f"{PREFIX}/explain", params=QUERY).json())


def test_percentiles_comparable_and_compare_match(clients):
    old, new = clients
    svc = old_api.service()
    from queueiq.service.schema import ProjectInput

    p = ProjectInput(**PROJECT)
    assert_close(svc.percentiles(p), new.get(f"{PREFIX}/percentiles", params=QUERY).json())
    assert_close(svc.comparable(p), new.get(f"{PREFIX}/comparable", params=QUERY).json())
    body = {"projects": [PROJECT, {**PROJECT, "name": "B", "fuel": "wind", "capacity_mw": 300}]}
    assert_close(
        old.post("/compare", json=body).json(), new.post(f"{PREFIX}/compare", json=body).json()
    )


@pytest.mark.parametrize(
    "change",
    [
        {"state": "IL"},
        {"county": "99999"},
        {"capacity_mw": 1e6},
        {"state": "IL", "capacity_mw": 1e6},
    ],
)
def test_input_problems_match_and_are_not_cached(clients, change):
    old, new = clients
    want = old.post("/predict", json={**PROJECT, **change})
    got = new.get(f"{PREFIX}/predict", params={**QUERY, **change})
    assert want.status_code == got.status_code == 422
    assert got.json() == want.json() and "cache-control" not in got.headers


@pytest.mark.parametrize(
    "params",
    [
        {**QUERY, "capacity_mw": "-5"},  # pydantic range
        {**QUERY, "fuel": "coal"},  # unknown fuel
        {**QUERY, "colour": "blue"},  # unknown parameter: rejected, so it cannot bust the cache
        {k: v for k, v in QUERY.items() if k != "iso"},  # missing field
    ],
)
def test_malformed_queries_are_rejected(clients, params):
    _, new = clients
    r = new.get(f"{PREFIX}/predict", params=params)
    assert r.status_code == 422 and "cache-control" not in r.headers
