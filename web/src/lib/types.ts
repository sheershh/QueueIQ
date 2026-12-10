// Shapes of the API's answers (src/queueiq/engine/api.py) and of src/data/site.json.

export type Fuel = "solar" | "wind" | "battery" | "gas" | "other";
export type Outcome = "withdrawn" | "operational";
export type GridKey = "withdrawn" | "operational" | "waiting";

export interface Project {
  name?: string;
  iso: string;
  state: string;
  county: string | null;
  fuel: Fuel;
  capacity_mw: number;
  storage: boolean;
}

export interface CountyInfo {
  key: string;
  name: string;
  assumed: boolean;
}

export interface Headline {
  key: "withdrawn_3y" | "operational_3y" | "operational_5y" | "months_in_queue_5y";
  label: string;
  outcome: Outcome | null;
  months: number;
  model: number;
  low: number;
  high: number;
}

export interface Curve {
  model: number[];
  low: number[];
  high: number[];
}

export interface Prediction {
  project: Project;
  county: CountyInfo;
  months: number[];
  curves: Record<Outcome, Curve>;
  headline: Headline[];
}

export interface Comparable {
  n: number;
  withdrawn: number;
  operational: number;
  waiting: number;
  iso: string;
  fuel: string | null;
  fallback: boolean;
  years: [number, number];
  horizon_months: number;
}

export interface Evidence {
  auc: number;
  auc_min: number;
  auc_max: number;
  label: string;
  n: number;
  cases: number;
  block: string;
}

export interface PercentileTarget {
  percentile: number;
  value: number;
  evidence: Evidence;
}

export interface Percentiles {
  reference_years: [number, number];
  reference_n: number;
  targets: { withdrawn_3y: PercentileTarget; operational_3y: PercentileTarget };
}

export type ExplainKey = "withdrawn_3y" | "operational_5y";

export interface Contribution {
  group: string;
  points: number;
  value: string;
}

export interface ExplainTarget {
  label: string;
  outcome: Outcome;
  months: number;
  prediction: number;
  baseline: number;
  contributions: Contribution[];
}

export interface Explanation {
  project: Project;
  county: CountyInfo;
  targets: Record<ExplainKey, ExplainTarget>;
  text: Record<ExplainKey, string>;
  drivers: Record<ExplainKey, string>;
}

export interface CountyOption {
  key: string;
  name: string;
}

export interface PastOrigin {
  block: string;
  origin: number;
  n: number;
}

export interface BandOutcome {
  observed: number;
  band_low: number;
  band_high: number;
  inside_band: boolean;
  cases: number;
}

export interface Story {
  n: number;
  years: [number, number];
  isos: string[];
  gw: number;
  outcomes: Record<"withdrawn" | "operational" | "waiting", { n: number; gw: number }>;
  as_of: string;
  counties_with_requests: number;
  busiest_county: { key: string; name: string; state: string; requests: number };
}

export interface Site {
  story: Story;
  hero: {
    years: [number, number];
    horizon_months: number;
    n: number;
    counts: Record<GridKey, number>;
    isos: string[];
  };
  options: {
    isos: string[];
    fuels: Fuel[];
    states: Record<string, string[]>;
    counties: Record<string, CountyOption[]>;
    county_when_empty: Record<string, string>;
    unknown_county_key: string;
    capacity_mw: { min_exclusive: number; max: number };
    max_compare: number;
    state_isos: Record<string, string[]>;
    largest_state: Record<string, string>;
  };
  context: {
    entry_date: string;
    outcomes_as_of: string;
    trained_on_rows: number;
    evaluated_months: number;
    background_years: [number, number];
    calibration_warning: string;
    observed_reference: Record<ExplainKey, { cohort: number; n: number; observed: number }>;
    phase5_final_test_calibration: Record<
      Outcome,
      { predicted: number; observed: number; cases: number; n: number }
    >;
    past_error_range: {
      origins: PastOrigin[];
      final_test_check: { test_years: number[]; outcomes: Record<Outcome, BandOutcome> };
    };
    data_attribution: { text: string; source: string; license: string; changes: string };
  };
  signal: Record<Outcome, Evidence>;
  percentile_reference: { years: [number, number]; n: number };
  comparable: Record<"36" | "60", { years: [number, number]; horizon_months: number; min_n: number }>;
}
