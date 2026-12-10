"""Static data for the website (`make site-data`, decisions D-064).

Reads the lean engine's files (build/engine/, `make engine`) and the Census shapes, and writes:
- web/src/data/site.json: the home-page cohort (one dot per real project), input options,
  context, evidence and reference years: everything the page shows before any API call;
- web/public/data/counties.json, states.json: map shapes (coordinates rounded to ~100 m) with
  each county's recent requests and withdrawn share joined in.
Every number is copied or summed from the engine export; nothing is typed by hand. The output is
small and committed, so the site builds without Python.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "build" / "engine"
ASSETS = ROOT / "src" / "queueiq" / "assets"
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

    site = {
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
    sizes = {p.name: p.stat().st_size for p in [SITE, *MAP_DIR.glob("*.json")]}
    print({k: f"{v / 1e3:.0f} KB" for k, v in sizes.items()}, "hero:", site["hero"])


if __name__ == "__main__":
    main()
