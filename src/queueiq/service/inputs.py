"""What a user can ask about: one hypothetical project entering the queue (decisions D-047).

Two layers of validation:
1. `ProjectInput` (pydantic) checks types and simple ranges (capacity > 0, known fuel and ISO).
2. `Options.check` checks against the data: the state must have enough in-scope history in that
   grid operator, the county must be in that state, and capacity must lie inside the range the
   model was trained on (a forest cannot extrapolate beyond it).
"""

from dataclasses import dataclass

import pandas as pd

from queueiq.features.congestion import county_key
from queueiq.service.schema import (  # noqa: F401  (re-exported: the service's public names)
    FUELS,
    ISOS,
    MAX_COMPARE,
    MIN_STATE_ROWS,
    UNKNOWN_COUNTY,
    CompareRequest,
    InputError,
    ProjectInput,
)


@dataclass
class County:
    key: str
    name: str
    fips_code: str | None
    county: str | None
    requests: int  # LBNL rows with this county key (any year, any region)


@dataclass
class Options:
    states: dict[str, list[str]]  # iso -> states offered
    counties: dict[str, list[County]]  # state -> counties seen in LBNL data (any region)
    capacity_max: float
    largest_state: dict[str, str]  # iso -> state with the most in-scope projects (form default)
    state_isos: dict[str, list[str]]  # state -> ISOs offering it, most in-scope projects first

    @classmethod
    def from_entries(
        cls, entries: pd.DataFrame, map_counties: list[dict] | None = None
    ) -> "Options":
        """map_counties: [{key, name, state}] for every county in the covered states (from the
        Census shapes). Counties with no LBNL rows are added with requests=0, so any county on
        the map can be chosen: no earlier requests there is a real, valid answer."""
        scoped = entries[entries["in_model_scope"]]
        counts = scoped.groupby(["iso", "state"]).size()
        states = {
            iso: sorted(counts[iso][counts[iso] >= MIN_STATE_ROWS].index.tolist())
            if iso in counts.index.get_level_values(0)
            else []
            for iso in ISOS
        }
        offered = {s for v in states.values() for s in v}
        df = entries[entries["state"].isin(offered)].assign(key=county_key(entries))
        df = df[df["key"].notna()]
        counties: dict[str, list[County]] = {}
        for (state, key), g in df.groupby(["state", "key"], sort=True):
            names = g["county"].dropna()
            name = names.mode().iloc[0] if len(names) else key
            fips = g["fips_code"].dropna()
            counties.setdefault(state, []).append(
                County(
                    key=key,
                    name=str(name),
                    fips_code=str(fips.iloc[0]) if len(fips) else None,
                    county=str(name) if len(names) else None,
                    requests=len(g),
                )
            )
        for mc in map_counties or []:
            have = {c.key for c in counties.get(mc["state"], [])}
            if mc["state"] in offered and mc["key"] not in have:
                counties.setdefault(mc["state"], []).append(
                    County(
                        key=mc["key"],
                        name=mc["name"],
                        fips_code=mc["key"],
                        county=mc["name"],
                        requests=0,
                    )
                )
        for state in counties:
            counties[state].sort(key=lambda c: c.name)
        largest = {iso: counts[iso].idxmax() for iso in ISOS if states[iso]}
        state_isos = {
            s: sorted((i for i in ISOS if s in states[i]), key=lambda i: -counts[(i, s)])
            for s in offered
        }
        return cls(states, counties, float(scoped["capacity_mw"].max()), largest, state_isos)

    def busiest_county(self, state: str) -> County | None:
        """Form default: the county with the most past requests in the state."""
        return max(self.counties.get(state, []), key=lambda c: c.requests, default=None)

    def county(self, state: str, key: str) -> County | None:
        return next((c for c in self.counties.get(state, []) if c.key == key), None)

    def resolve_county(self, p: ProjectInput) -> tuple[County | None, bool]:
        """(county used, whether it was assumed). None means 'unknown' (county not recorded)."""
        if p.county is None:
            return self.busiest_county(p.state), True
        if p.county == UNKNOWN_COUNTY:
            return None, False
        return self.county(p.state, p.county), False

    def county_info(self, p: ProjectInput) -> dict:
        county, assumed = self.resolve_county(p)
        return {
            "key": county.key if county else UNKNOWN_COUNTY,
            "name": county.name if county else "not recorded",
            "assumed": assumed,
        }

    def check(self, p: ProjectInput) -> None:
        problems = []
        if p.state not in self.states[p.iso]:
            problems.append(
                f"{p.state} is not offered for {p.iso}: the model has fewer than "
                f"{MIN_STATE_ROWS} past projects there. Choose one of "
                f"{', '.join(self.states[p.iso])}."
            )
        elif p.county not in (None, UNKNOWN_COUNTY) and self.county(p.state, p.county) is None:
            problems.append(f"County {p.county!r} is not a {p.state} county in the LBNL data.")
        if p.capacity_mw > self.capacity_max:
            problems.append(
                f"Capacity must be at most {self.capacity_max:,.0f} MW, the largest project "
                "the model was trained on."
            )
        if problems:
            raise InputError(problems)

    def as_dict(self) -> dict:
        return {
            "isos": list(ISOS),
            "fuels": list(FUELS),
            "states": self.states,
            "counties": {
                s: [{"key": c.key, "name": c.name} for c in v] for s, v in self.counties.items()
            },
            "county_when_empty": {s: self.busiest_county(s).name for s in self.counties},
            "unknown_county_key": UNKNOWN_COUNTY,
            "capacity_mw": {"min_exclusive": 0, "max": self.capacity_max},
            "max_compare": MAX_COMPARE,
        }
