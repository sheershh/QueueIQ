"""Static data for the website (`make site-data`, decisions D-064).

Reads the lean engine's files (build/engine/, `make engine`), the processed queue table
(data/processed/, `make data`) and the Census shapes, and writes:
- web/src/data/site.json: the story's numbers (requests, capacity and outcomes since 2010), the
  opening cohort, input options, context, evidence and reference years: everything the site
  shows before any API call;
- web/public/data/counties.json, states.json: map shapes (coordinates rounded to ~100 m) with
  each county's recent requests and withdrawn share joined in;
- web/public/data/county-points.json: one light per county with recent requests (its centroid,
  requests and withdrawn share), for the 3D globe.
Every number is copied, counted or summed by this script; nothing is typed by hand. The output is
generated and gitignored (decision D-064).
"""

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "build" / "engine"
ASSETS = ROOT / "src" / "queueiq" / "assets"
QUEUE = ROOT / "data" / "processed" / "queue_entries.parquet"
SITE = ROOT / "web" / "src" / "data" / "site.json"
MAP_DIR = ROOT / "web" / "public" / "data"
HERO_HORIZON = "60"  # five years: the longest horizon with a fully followed cohort


def read(name: str) -> dict:
    return json.loads((ENGINE / name).read_text())


def hero(meta: dict) -> dict:
    """Outcome counts of every project in the latest fully followed 5-year cohort."""
    table = meta["comparable_outcomes"][HERO_HORIZON]
    counts = {"withdrawn": 0, "operational": 0, "waiting": 0}
    for row in table["by_iso"].values():
        for k in counts:
            counts[k] += round(row["n"] * row[k])  # shares are count / n, so this is exact
    n = sum(r["n"] for r in table["by_iso"].values())
    if sum(counts.values()) != n:
        raise ValueError("outcome counts do not add up to the cohort size")
    return {
        "years": table["years"],
        "horizon_months": table["horizon_months"],
        "n": n,
        "counts": counts,
        "isos": sorted(table["by_iso"]),
    }


def story(context: dict, crowd: dict, names: dict) -> dict:
    """Counts and capacity of every request the model covers, by outcome at the data cutoff."""
    q = pd.read_parquet(QUEUE)
    q = q[q["in_model_scope"]]
    if len(q) != context["trained_on_rows"]:
        raise ValueError("the processed table and the engine disagree on the number of requests")
    label = {"withdrawn": "withdrawn", "operational": "operational", "censored": "waiting"}
    outcomes = {}
    for key, name in label.items():
        part = q[q["outcome"] == key]
        gw = round(float(part["capacity_mw"].sum()) / 1e3, 1)
        outcomes[name] = {"n": int(len(part)), "gw": gw}
    if sum(o["n"] for o in outcomes.values()) != len(q):
        raise ValueError("outcomes do not cover every request")
    # Counties in the states the model covers (the ones the site draws), with any request in the
    # five years before the cutoff, from every queue in the data (congestion is about place, D-023)
    shown = [crowd[k] for k in names if k in crowd and crowd[k]["requests_5y"] > 0]
    busiest = max(shown, key=lambda r: r["requests_5y"])
    return {
        "n": int(len(q)),
        "years": [int(q["queue_year"].min()), int(q["queue_year"].max())],
        "isos": sorted(q["iso"].unique().tolist()),
        "gw": round(float(q["capacity_mw"].sum()) / 1e3, 1),
        "outcomes": outcomes,
        "as_of": context["outcomes_as_of"],
        "counties_with_requests": len(shown),
        "busiest_county": {
            "key": busiest["county_key"],
            "name": names[busiest["county_key"]][0],
            "state": names[busiest["county_key"]][1],
            "requests": int(busiest["requests_5y"]),
        },
    }


def ring_centroid(ring: list) -> tuple[float, float, float]:
    """Area and centroid of one polygon ring (shoelace formula, planar lon/lat)."""
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1], strict=True):
        cross = x0 * y1 - x1 * y0
        a += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if a == 0:
        return 0.0, ring[0][0], ring[0][1]
    return abs(a) / 2, cx / (3 * a), cy / (3 * a)


def centroid(geom: dict) -> tuple[float, float]:
    """Centroid of a county's largest outer ring (good enough for a light on a globe)."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    _, x, y = max(ring_centroid(p[0]) for p in polys)
    return x, y


def rounded(coords, digits: int = 3):
    if isinstance(coords[0], (int, float)):
        return [round(c, digits) for c in coords]
    return [rounded(c, digits) for c in coords]


def shapes(name: str, extra) -> dict:
    g = json.loads((ASSETS / f"{name}.geojson").read_text())
    feats = []
    for f in g["features"]:
        geom = {"type": f["geometry"]["type"], "coordinates": rounded(f["geometry"]["coordinates"])}
        feats.append({"type": "Feature", "properties": extra(f["properties"]), "geometry": geom})
    return {"type": "FeatureCollection", "features": feats}


def main() -> None:
    options, context, meta, spec = (
        read(n) for n in ("options.json", "context.json", "meta.json", "spec.json")
    )
    crowd = {r["county_key"]: r for r in read("crowding.json")}
    names = {
        f["properties"]["key"]: (f["properties"]["name"], f["properties"]["state"])
        for f in json.loads((ASSETS / "counties.geojson").read_text())["features"]
    }

    site = {
        "story": story(context, crowd, names),
        "hero": hero(meta),
        "options": {
            **options,
            "state_isos": spec["state_isos"],
            "largest_state": spec["largest_state"],
        },
        "context": context,
        "signal": meta["signal_strength"],
        "percentile_reference": {k: meta["percentile_reference"][k] for k in ("years", "n")},
        "comparable": {
            h: {k: t[k] for k in ("years", "horizon_months", "min_n")}
            for h, t in meta["comparable_outcomes"].items()
        },
    }
    SITE.parent.mkdir(parents=True, exist_ok=True)
    SITE.write_text(json.dumps(site, separators=(",", ":")) + "\n")

    def county_props(p: dict) -> dict:
        r = crowd.get(p["key"])
        return {
            **p,
            "requests": int(r["requests_5y"]) if r else 0,
            "share": r["withdrawn_share"] if r and r["requests_5y"] else None,
        }

    MAP_DIR.mkdir(parents=True, exist_ok=True)
    for name, extra in (("counties", county_props), ("states", lambda p: p)):
        (MAP_DIR / f"{name}.json").write_text(
            json.dumps(shapes(name, extra), separators=(",", ":")) + "\n"
        )

    # One light per county with requests, brightest first: [lon, lat, requests, withdrawn share]
    lights = []
    for f in json.loads((ASSETS / "counties.geojson").read_text())["features"]:
        r = crowd.get(f["properties"]["key"])
        if r and r["requests_5y"] > 0:
            lon, lat = centroid(f["geometry"])
            share = round(r["withdrawn_share"], 3)
            lights.append([round(lon, 3), round(lat, 3), int(r["requests_5y"]), share])
    lights.sort(key=lambda p: -p[2])
    (MAP_DIR / "county-points.json").write_text(json.dumps(lights, separators=(",", ":")) + "\n")
    sizes = {p.name: p.stat().st_size for p in [SITE, *MAP_DIR.glob("*.json")]}
    print({k: f"{v / 1e3:.0f} KB" for k, v in sizes.items()})
    print("story:", site["story"])


if __name__ == "__main__":
    main()
