import { describe, expect, it } from "vitest";
import { gridCounts, historySentence, pct2, shareText, uniqueName } from "./format";

describe("format", () => {
  it("rounds shares to 100 squares that always add up", () => {
    const c = { withdrawn: 0.6135, operational: 0.0493, waiting: 0.3372 };
    const g = gridCounts(c);
    expect(g.withdrawn + g.operational + g.waiting).toBe(100);
    expect(g).toEqual({ withdrawn: 61, operational: 5, waiting: 34 });
    expect(gridCounts({ withdrawn: 1 / 3, operational: 1 / 3, waiting: 1 / 3 })).toEqual({
      withdrawn: 34,
      operational: 33,
      waiting: 33,
    });
  });

  it("words shares like the Streamlit app", () => {
    expect(shareText(0)).toBe("none");
    expect(shareText(0.004)).toBe("under 1%");
    expect(shareText(0.3172)).toBe("32%");
    expect(pct2(0.000303)).toBe("0.03%");
  });

  it("writes the history sentence, with the fallback when a group is small", () => {
    const c = {
      n: 2163, withdrawn: 0.32, operational: 0.004, waiting: 0.676, iso: "PJM", fuel: "solar",
      fallback: false, years: [2019, 2022] as [number, number], horizon_months: 36,
    };
    expect(historySentence(c, "PJM", "solar")).toBe(
      "Of 2,163 PJM solar projects that entered in 2019–2022, 32% had withdrawn within 3 years, " +
        "under 1% were operating and 68% were still waiting.",
    );
    expect(historySentence({ ...c, fallback: true }, "PJM", "gas")).toMatch(
      /^Too few PJM gas projects to report on their own, so this uses all 2,163 PJM projects/,
    );
  });

  it("keeps shortlist names unique", () => {
    expect(uniqueName("A", ["A", "A (2)"])).toBe("A (3)");
    expect(uniqueName("B", ["A"])).toBe("B");
  });
});
