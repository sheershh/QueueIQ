"""The prediction service on numpy alone (decisions D-062).

`Engine` answers the same questions as `service.predict.Service` (predict, compare, explain,
percentiles, comparable history, options, context, map crowding) and returns the same JSON, but
loads only the files written by `engine/export.py`: arrays for the two forests, the
preprocessing spec, and the congestion features of every county a user can pick. No pandas,
scikit-learn or raw queue data is needed, so it starts in about a second and fits in a small
serverless function. tests/test_engine.py checks it against the full service.
"""

import json
import math
from pathlib import Path

import numpy as np

from queueiq.engine.forest import CompactForest
from queueiq.evaluation.recalibrate import CAUSE_KEYS, apply_scaling, past_error_band
from queueiq.explain.groups import describe
from queueiq.models.combine import cif_from_cumulative_hazards

MIN_POINTS = 0.5  # same as explain/text.py: smaller contributions are not mentioned
CAUSE_CODES = {"operational": 1, "withdrawn": 2}


class EngineInputError(ValueError):
    """Input is well-formed but outside what the model can answer (same as InputError)."""

    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems))


def project_defaults(p: dict) -> dict:
    """The fields of service.inputs.ProjectInput, with its defaults (callers validate types)."""
    return {
        "name": p.get("name", "Project"),
        "iso": p["iso"],
        "state": p["state"],
        "county": p.get("county"),
        "fuel": p["fuel"],
        "capacity_mw": float(p["capacity_mw"]),
        "storage": bool(p.get("storage", False)),
    }


def months_in_queue(cif: dict[str, np.ndarray], upto: int) -> np.ndarray:
    """Same as service.predict.months_in_queue."""
    surv = 1 - cif["operational"][:, :upto] - cif["withdrawn"][:, :upto]
    prev = np.concatenate([np.ones((len(surv), 1)), surv[:, :-1]], axis=1)
    return ((prev + surv) / 2).sum(axis=1)


def shapley_from_values(v: np.ndarray, n: int) -> np.ndarray:
    """Same as explain/shapley.shapley_from_values (exact, over 2^n coalitions)."""
    weights = [math.factorial(k) * math.factorial(n - k - 1) / math.factorial(n) for k in range(n)]
    phi = np.zeros(n)
    for mask in range(2**n):
        size = bin(mask).count("1")
        for g in range(n):
            if not mask >> g & 1:
                phi[g] += weights[size] * (v[mask | (1 << g)] - v[mask])
    return phi


class Engine:
    def __init__(self, folder: Path, mmap: bool = False):
        folder = Path(folder)
        read = lambda name: json.loads((folder / name).read_text())  # noqa: E731
        self.spec = read("spec.json")
        self.meta = read("meta.json")
        self.options_dict = read("options.json")
        self.context_dict = read("context.json")
        self.places = read("places.json")
        self.crowding_rows = read("crowding.json")
        self.forests = {
            k: CompactForest.load(folder / f"forest_{k}", mmap=mmap) for k in CAUSE_KEYS
        }
        self.background = np.load(folder / "background.npy")
        self.columns = self.spec["columns"]
        self.col = {c: i for i, c in enumerate(self.columns)}
        self.grid = np.asarray(self.spec["grid"])
        self.groups = list(self.spec["group_columns"])
        self.counties = {s: v for s, v in self.spec["counties"].items()}

    # -- inputs ---------------------------------------------------------------------------
    def busiest_county(self, state: str) -> dict | None:
        cs = self.counties.get(state, [])
        return max(cs, key=lambda c: c["requests"], default=None)  # first of equals, as before

    def county(self, state: str, key: str) -> dict | None:
        return next((c for c in self.counties.get(state, []) if c["key"] == key), None)

    def resolve_county(self, p: dict) -> tuple[dict | None, bool]:
        if p["county"] is None:
            return self.busiest_county(p["state"]), True
        if p["county"] == self.spec["unknown_county"]:
            return None, False
        return self.county(p["state"], p["county"]), False

    def county_info(self, p: dict) -> dict:
        county, assumed = self.resolve_county(p)
        return {
            "key": county["key"] if county else self.spec["unknown_county"],
            "name": county["name"] if county else "not recorded",
            "assumed": assumed,
        }

    def check(self, p: dict) -> None:
        """Same rules and messages as service.inputs.Options.check."""
        states = self.options_dict["states"]
        problems = []
        if p["state"] not in states[p["iso"]]:
            problems.append(
                f"{p['state']} is not offered for {p['iso']}: the model has fewer than "
                f"{self.spec['min_state_rows']} past projects there. Choose one of "
                f"{', '.join(states[p['iso']])}."
            )
        elif (
            p["county"] not in (None, self.spec["unknown_county"])
            and self.county(p["state"], p["county"]) is None
        ):
            problems.append(
                f"County {p['county']!r} is not a {p['state']} county in the LBNL data."
            )
        if p["capacity_mw"] > self.spec["capacity_max"]:
            problems.append(
                f"Capacity must be at most {self.spec['capacity_max']:,.0f} MW, the largest "
                "project the model was trained on."
            )
        if problems:
            raise EngineInputError(problems)

    def raw_features(self, p: dict) -> dict:
        """The model's raw features for p (what service.features.project_features returns)."""
        p = project_defaults(p)
        self.check(p)
        county, _ = self.resolve_county(p)
        key = county["key"] if county else self.spec["unknown_county"]
        place = self.places[f"{p['iso']}|{p['state']}|{key}"]
        if p["fuel"] == "battery":
            has_storage, is_hybrid = True, False
        else:
            has_storage = is_hybrid = p["storage"]
        row = {
            "log_capacity_mw": math.log1p(p["capacity_mw"]),
            "fuel_group": self.spec["fuel_group"][p["fuel"]],
            "iso": p["iso"],
            "state": p["state"],
            "is_hybrid": is_hybrid,
            "has_storage": has_storage,
        }
        row.update({c: (math.nan if v is None else v) for c, v in place.items()})
        return row

    def transform(self, row: dict) -> np.ndarray:
        """Same as the tree-mode models.preprocess.Preprocessor.transform, for one row."""
        s = self.spec["preprocess"]
        z = np.zeros(len(self.columns))
        for c in s["numeric"]:
            v = float(row[c])
            if c in s["with_missing"]:
                z[self.col[f"{c}_missing"]] = float(math.isnan(v))
            z[self.col[c]] = s["medians"][c] if math.isnan(v) else v
        for c in s["binary"]:
            z[self.col[c]] = float(row[c])
        for c in s["categorical"]:
            v = row[c] if row[c] is not None else s["other"]
            if c == "state" and v not in s["states"]:
                v = s["other"]
            if v not in s["levels"][c]:
                v = s["other"]
            name = f"{c}={v}"
            if name in self.col:
                z[self.col[name]] = 1.0
        return z

    # -- predictions ----------------------------------------------------------------------
    def predict_cif(self, Z: np.ndarray, months: int | None = None) -> dict[str, np.ndarray]:
        H = {k: f.cumulative_hazard(Z, months) for k, f in self.forests.items()}
        return cif_from_cumulative_hazards(H["operational"], H["withdrawn"])

    def _multipliers(self) -> list[dict]:
        return [o["multiplier"] for o in self.meta["past_error_range"]["origins"]]

    def _predict_rows(self, Z: np.ndarray) -> list[dict]:
        """Same output as Service._predict_rows."""
        cif = self.predict_cif(Z)
        mult = self._multipliers()
        band = past_error_band(cif, mult)
        redrawn = [apply_scaling(cif, c) for c in mult]
        upto = self.spec["queue_months"]
        queue = months_in_queue(cif, upto)
        queue_past = np.stack([months_in_queue(r, upto) for r in redrawn])
        out = []
        for i in range(len(Z)):
            curves = {
                k: {
                    "model": cif[k][i].tolist(),
                    "low": band[f"{k}_low"][i].tolist(),
                    "high": band[f"{k}_high"][i].tolist(),
                }
                for k in CAUSE_KEYS
            }
            headline = []
            for key, k, h, label in self.spec["headlines"]:
                past = [r[k][i, h - 1] for r in redrawn]
                headline.append(
                    {
                        "key": key,
                        "label": label,
                        "outcome": k,
                        "months": h,
                        "model": float(cif[k][i, h - 1]),
                        "low": float(min(past)),
                        "high": float(max(past)),
                    }
                )
            headline.append(
                {
                    "key": "months_in_queue_5y",
                    "label": f"Expected months in the queue, of the first {upto}",
                    "outcome": None,
                    "months": upto,
                    "model": float(queue[i]),
                    "low": float(queue_past[:, i].min()),
                    "high": float(queue_past[:, i].max()),
                }
            )
            out.append({"months": self.grid.tolist(), "curves": curves, "headline": headline})
        return out

    def predict(self, p: dict) -> dict:
        p = project_defaults(p)
        z = self.transform(self.raw_features(p))
        return {"project": p, "county": self.county_info(p), **self._predict_rows(z[None])[0]}

    def compare(self, projects: list[dict]) -> list[dict]:
        max_compare = self.options_dict["max_compare"]
        if not 1 <= len(projects) <= max_compare:
            raise EngineInputError([f"Compare between 1 and {max_compare} projects."])
        projects = [project_defaults(p) for p in projects]
        problems, rows = [], []
        for p in projects:
            try:
                rows.append(self.transform(self.raw_features(p)))
            except EngineInputError as e:
                problems += [f"{p['name']}: {msg}" for msg in e.problems]
        if problems:
            raise EngineInputError(problems)
        preds = self._predict_rows(np.stack(rows))
        return [
            {"project": p, "county": self.county_info(p), **r}
            for p, r in zip(projects, preds, strict=True)
        ]

    def percentiles(self, p: dict) -> dict:
        p = project_defaults(p)
        z = self.transform(self.raw_features(p))
        targets = self.spec["percentile_targets"]
        cif = self.predict_cif(z[None], months=max(h for _, h in targets.values()))
        ref = self.meta["percentile_reference"]
        out = {}
        for target, (k, h) in targets.items():
            q = np.asarray(ref["quantiles"][target])
            value = float(cif[k][0, h - 1])
            out[target] = {
                "percentile": float(np.interp(value, q, np.linspace(0, 100, len(q)))),
                "value": value,
                "evidence": self.meta["signal_strength"][k],
            }
        return {"reference_years": ref["years"], "reference_n": ref["n"], "targets": out}

    def comparable(self, p: dict) -> dict:
        """Same as Service.comparable (service/history.comparable_outcomes)."""
        out = {}
        for h, table in self.meta["comparable_outcomes"].items():
            span = {"years": table["years"], "horizon_months": table["horizon_months"]}
            group = table["by_iso_fuel"].get(f"{p['iso']}|{p['fuel']}")
            if group and group["n"] >= table["min_n"]:
                out[h] = {**group, "iso": p["iso"], "fuel": p["fuel"], "fallback": False, **span}
            else:
                out[h] = {**table["by_iso"][p["iso"]], "iso": p["iso"], "fuel": None,
                          "fallback": True, **span}  # fmt: skip
        return out

    # -- explanation ----------------------------------------------------------------------
    def shapley(self, z: np.ndarray) -> dict:
        """Exact grouped Shapley values (explain/shapley.explain) in preprocessed space: each
        group is a fixed set of columns, so swapping raw features or their columns is the same."""
        cols = [self.spec["group_columns"][g] for g in self.groups]
        B = self.background
        n, masks = len(cols), np.arange(2 ** len(cols))
        frame = np.repeat(B[None], len(masks), axis=0)  # (masks, background, columns)
        for g, c in enumerate(cols):
            use = np.flatnonzero((masks >> g) & 1)
            frame[np.ix_(use, np.arange(len(B)), c)] = z[c]
        targets = self.spec["targets"]
        cif = self.predict_cif(
            frame.reshape(-1, B.shape[1]), months=max(h for _, h, _ in targets.values())
        )
        result, prediction, baseline = {}, {}, {}
        for target, (k, h, _) in targets.items():
            v = cif[k][:, h - 1].reshape(len(masks), len(B)).mean(axis=1)
            result[target] = dict(zip(self.groups, shapley_from_values(v, n), strict=True))
            prediction[target], baseline[target] = float(v[-1]), float(v[0])
        return {"phi": result, "prediction": prediction, "baseline": baseline}

    def _drivers(self, phi: dict, row: dict, top: int = 3) -> dict[str, str]:
        """Same text as explain/text.drivers."""
        out = {}
        for target in self.spec["targets"]:
            contrib = sorted(
                ((g, 100 * v) for g, v in phi[target].items()), key=lambda t: -abs(t[1])
            )
            contrib = [(g, v) for g, v in contrib if abs(v) >= MIN_POINTS][:top]
            up = [f"{g} ({v:+.1f} points: {describe(g, row)})" for g, v in contrib if v > 0]
            down = [f"{g} ({v:+.1f} points: {describe(g, row)})" for g, v in contrib if v < 0]
            parts = []
            if up:
                parts.append("Pushing it up: " + "; ".join(up) + ".")
            if down:
                parts.append("Pulling it down: " + "; ".join(down) + ".")
            if not up and not down:
                parts.append("No feature group moves it by half a point or more.")
            out[target] = " ".join(parts)
        return out

    def explain(self, p: dict) -> dict:
        """Same output as Service.explain."""
        p = project_defaults(p)
        row = self.raw_features(p)
        s = self.shapley(self.transform(row))
        moves = self._drivers(s["phi"], row)
        targets, texts = {}, {}
        for target, (outcome, h, label) in self.spec["targets"].items():
            pred, base = s["prediction"][target], s["baseline"][target]
            targets[target] = {
                "label": label,
                "outcome": outcome,
                "months": h,
                "prediction": pred,
                "baseline": base,
                "contributions": [
                    {
                        "group": g,
                        "points": float(100 * s["phi"][target][g]),
                        "value": describe(g, row),
                    }
                    for g in self.groups
                ],
            }
            ref = self.meta["observed_reference"][target]
            texts[target] = " ".join(
                [
                    f"{label}: {100 * pred:.1f}%.",
                    "Model's average prediction for recent entrants: "
                    f"{100 * base:.1f}%; observed for {ref['cohort']} entrants "
                    f"(latest with full {h // 12}-year follow-up): "
                    f"{100 * ref['observed']:.1f}%.",
                    moves[target],
                ]
            )
        return {
            "project": p,
            "county": self.county_info(p),
            "targets": targets,
            "text": texts,
            "drivers": moves,
        }

    # -- static answers -------------------------------------------------------------------
    def options(self) -> dict:
        return self.options_dict

    def context(self) -> dict:
        return self.context_dict

    def crowding(self) -> list[dict]:
        return self.crowding_rows

    def health(self) -> dict:
        m = self.meta
        return {
            "status": "ok",
            "model": m["primary_configuration"],
            "trained_on_rows": m["trained_on_rows"],
            "outcomes_as_of": m["outcomes_as_of"],
            "entry_date": m["entry_date"],
        }
