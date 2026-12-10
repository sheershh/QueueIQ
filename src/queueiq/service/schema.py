"""Request shapes and input errors, without pandas (decisions D-047, D-063).

Shared by the full service (service/inputs.py re-exports everything here) and the lean engine,
so both validate requests the same way and report the same messages.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ISOS = ("PJM", "MISO", "CAISO", "SPP")  # model scope (D-019)
FUELS = ("solar", "wind", "battery", "gas", "other")  # features.tabular.MAIN_FUELS + "other"
MIN_STATE_ROWS = 20  # states with fewer in-scope projects in that ISO are not offered
MAX_COMPARE = 5
UNKNOWN_COUNTY = "unknown"  # county not recorded: treated like LBNL rows with no county


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field("Project", min_length=1, max_length=40, description="Label for comparisons")
    iso: Literal["PJM", "MISO", "CAISO", "SPP"]
    state: str = Field(min_length=2, max_length=2, description="Two-letter state code")
    county: str | None = Field(
        None,
        description="County key from /options (usually the 5-digit FIPS code), or 'unknown' for a "
        "county that is not recorded. Left empty, the county with the most past requests in the "
        "state is assumed, and the response says which one.",
    )
    fuel: Literal["solar", "wind", "battery", "gas", "other"]
    capacity_mw: float = Field(gt=0, description="Capacity of the primary resource, MW")
    storage: bool = Field(False, description="Paired with battery storage (ignored for battery)")

    def flags(self) -> tuple[bool, bool]:
        """(has_storage, is_hybrid), following how LBNL rows combine them (D-047)."""
        if self.fuel == "battery":
            return True, False
        return self.storage, self.storage


class CompareRequest(BaseModel):
    projects: list[ProjectInput] = Field(min_length=1, max_length=MAX_COMPARE)


class InputError(ValueError):
    """Input is well-formed but outside what the model can answer."""

    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems))
