// Wording and number formats, ported from src/queueiq/app/present.py so the site and the
// Streamlit app say the same things the same way.
import type { BandOutcome, Comparable, Evidence, Fuel, GridKey, Headline, Outcome } from "./types";

export const STAT_LABELS: Record<Headline["key"], string> = {
  withdrawn_3y: "Withdraws within 3 years",
  operational_3y: "Operating within 3 years",
  operational_5y: "Operating within 5 years",
  months_in_queue_5y: "Expected months in queue",
};

export const STAT_HELP: Record<Headline["key"], string> = {
  withdrawn_3y: "Chance the project has left the queue within 36 months of entry.",
  operational_3y: "Chance the project has reached commercial operation within 36 months.",
  operational_5y: "Chance the project has reached commercial operation within 60 months.",
  months_in_queue_5y:
    "Expected months still waiting in the queue during the first 60 months after entry " +
    "(60 would mean it never leaves in that time).",
};

export const TECH_LABELS: Record<Fuel, string> = {
  solar: "Solar",
  wind: "Wind",
  battery: "Battery",
  gas: "Gas",
  other: "Other",
};

const TECH_PHRASES: Record<Fuel, string> = {
  solar: "solar",
  wind: "wind",
  battery: "battery",
  gas: "gas",
  other: "other-technology",
};

export const OTHER_FUELS = "Hydro, nuclear, offshore wind and other technologies.";

export const GRID_ORDER: GridKey[] = ["withdrawn", "operational", "waiting"];
export const GRID_LABELS: Record<GridKey, string> = {
  withdrawn: "Withdrawn",
  operational: "Operating",
  waiting: "Still waiting",
};

export const OUTCOME_LABELS: Record<Outcome, string> = {
  operational: "Reached operation",
  withdrawn: "Withdrawn",
};

export const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;

/** Two decimals under 1%, so 0.03% doesn't print as 0.0%. */
export const pct2 = (x: number): string => (x < 0.01 ? `${(100 * x).toFixed(2)}%` : pct(x));

export const int = (n: number): string => Math.round(n).toLocaleString("en-US");

export const span = (low: number, high: number): string =>
  `${(100 * low).toFixed(1)}–${(100 * high).toFixed(1)}%`;

export function statValue(h: Headline): string {
  return h.outcome === null ? `${h.model.toFixed(0)} of ${h.months}` : pct(h.model);
}

export function rangeNumbers(h: Headline): string {
  return h.outcome === null ? `${h.low.toFixed(0)}–${h.high.toFixed(0)}` : span(h.low, h.high);
}

export function plural(n: number, word: string): string {
  return `${int(n)} ${word}${n === 1 ? "" : "s"}`;
}

export function shareText(x: number): string {
  if (x === 0) return "none";
  if (x < 0.005) return "under 1%";
  return `${Math.round(100 * x)}%`;
}

/** "Of 2,163 PJM solar projects that entered in 2019–2022, 32% had withdrawn within 3 years, ..." */
export function historySentence(c: Comparable, iso: string, fuel: Fuel): string {
  const years = `${c.years[0]}–${c.years[1]}`;
  const horizon = c.horizon_months / 12;
  const tail =
    `${shareText(c.withdrawn)} had withdrawn within ${horizon} years, ` +
    `${shareText(c.operational)} were operating and ${shareText(c.waiting)} were still waiting.`;
  if (c.fallback) {
    return (
      `Too few ${iso} ${TECH_PHRASES[fuel]} projects to report on their own, so this uses ` +
      `all ${int(c.n)} ${iso} projects that entered in ${years}: ${tail}`
    );
  }
  return `Of ${int(c.n)} ${iso} ${TECH_PHRASES[fuel]} projects that entered in ${years}, ${tail}`;
}

/** Shares as whole squares out of 100 (largest remainder, so they always add up to 100). */
export function gridCounts(c: Pick<Comparable, GridKey>): Record<GridKey, number> {
  const raw = Object.fromEntries(GRID_ORDER.map((k) => [k, 100 * c[k]])) as Record<GridKey, number>;
  const counts = Object.fromEntries(GRID_ORDER.map((k) => [k, Math.floor(raw[k])])) as Record<
    GridKey,
    number
  >;
  const missing = 100 - GRID_ORDER.reduce((s, k) => s + counts[k], 0);
  [...GRID_ORDER]
    .sort((a, b) => raw[b] - counts[b] - (raw[a] - counts[a]))
    .slice(0, missing)
    .forEach((k) => (counts[k] += 1));
  return counts;
}

export function evidenceText(e: Evidence, label: string): string {
  return (
    `${label}: in back-tests, given one project that had this outcome and one that did not, ` +
    `the model ranked them the right way round ${Math.round(100 * e.auc)}% of the time ` +
    "(a coin flip would be 50%)."
  );
}

const OUTCOME_PHRASES: Record<Outcome, string> = {
  withdrawn: "withdrawing",
  operational: "reaching operation",
};

/** How the most recent checked cohort compares with the past-error band (D-051). */
export function bandCheckText(check: {
  test_years: number[];
  outcomes: Record<Outcome, BandOutcome>;
}): string {
  const years = check.test_years.join("–");
  return (["withdrawn", "operational"] as Outcome[])
    .map((k) => {
      const v = check.outcomes[k];
      const band = span(v.band_low, v.band_high);
      const what = `${OUTCOME_PHRASES[k]} within 3 years`;
      if (v.inside_band) return `For ${what}, the observed ${pct(v.observed)} fell inside the band (${band}).`;
      const cases = `${v.cases} project${v.cases === 1 ? "" : "s"}`;
      return (
        `For ${what}, the most recent checked cohort was off by more than the band: the band ` +
        `for ${years} entrants was ${band}, but ${pct2(v.observed)} happened (${cases}).`
      );
    })
    .join(" ");
}

export function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function uniqueName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  let i = 2;
  while (taken.includes(`${name} (${i})`)) i += 1;
  return `${name} (${i})`;
}

export function describeProject(p: {
  fuel: Fuel;
  storage: boolean;
  capacity_mw: number;
  state: string;
  iso: string;
  countyName?: string;
}): string {
  const storage = p.storage && p.fuel !== "battery" ? " + storage" : "";
  const where = p.countyName ? `${p.countyName}, ${p.state}` : p.state;
  return `${int(p.capacity_mw)} MW ${TECH_LABELS[p.fuel].toLowerCase()}${storage}, ${where} (${p.iso})`;
}
