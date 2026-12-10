// "How sure is this?": what was checked, with the evaluation's own numbers (src/data/site.json).
import { bandCheckText, int, longDate, pct2, plural } from "@/lib/format";
import type { Outcome, Site } from "@/lib/types";
import { C } from "@/lib/palette";

const REPO = "https://github.com/sheershh/QueueIQ";
const MODEL_CARD = `${REPO}/blob/main/docs/model_card.md`;
const COLOR: Record<Outcome, string> = { withdrawn: C.withdrawn, operational: C.operational };
const PHRASE: Record<Outcome, string> = {
  withdrawn: "Withdrawing within 3 years",
  operational: "Reaching operation within 3 years",
};

function PredictedVsObserved({ site }: { site: Site }) {
  const cal = site.context.phase5_final_test_calibration;
  const years = site.context.past_error_range.final_test_check.test_years.join("–");
  const max = Math.max(...(["withdrawn", "operational"] as Outcome[]).map((k) => cal[k].predicted));
  return (
    <figure className="mt-6">
      <figcaption className="mb-4 text-[15px] text-muted">
        {years} entrants (n = {int(cal.withdrawn.n)}): what the model predicted, and what happened.
      </figcaption>
      <div className="space-y-6">
        {(["withdrawn", "operational"] as Outcome[]).map((k) => (
          <div key={k}>
            <div className="mb-2 font-medium">{PHRASE[k]}</div>
            {[
              { label: "Predicted", v: cal[k].predicted, solid: false },
              { label: "Observed", v: cal[k].observed, solid: true },
            ].map((r) => (
              <div key={r.label} className="grid grid-cols-[88px_1fr] items-center gap-3 text-[15px]">
                <span className="text-muted">{r.label}</span>
                <div className="flex items-center gap-2">
                  <span
                    className="block h-[14px] rounded-[3px]"
                    style={{
                      width: `max(${(r.v / max) * 70}%, 2px)`,
                      background: r.solid ? COLOR[k] : "transparent",
                      border: r.solid ? "none" : `2px solid ${COLOR[k]}`,
                    }}
                  />
                  <span>
                    {pct2(r.v)}
                    {r.solid && cal[k].cases < 10 ? ` (${plural(cal[k].cases, "project")})` : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </figure>
  );
}

export default function Method({ site }: { site: Site }) {
  const ctx = site.context;
  const s = site.signal;
  const origins = ctx.past_error_range.origins;
  return (
    <div className="mx-auto max-w-[1200px] px-6 md:px-10">
      <h1 className="text-[44px] leading-[1.04] font-medium tracking-[-0.035em] md:text-[64px]">How sure is this?</h1>
      <p className="mt-4 max-w-[44rem] text-[18px] leading-relaxed text-ink/75">
        Less sure than a single number suggests, which is why the answer leads with what really happened to
        comparable projects. Here is what was checked.
      </p>

      <div className="mt-12 grid gap-x-16 gap-y-14 lg:grid-cols-2">
        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">The percentages run high</h3>
          <p className="mt-3 max-w-[36rem]">
            On the final test, run once on projects the model never saw, it overstated both outcomes. So its numbers
            are for comparing setups with each other, not literal odds.
          </p>
          <PredictedVsObserved site={site} />
        </div>

        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">Its ranking is more useful</h3>
          <p className="mt-3 max-w-[36rem]">
            Given one project that reached an outcome and one that did not, how often does the model rank them the
            right way round? A coin flip manages 50%.
          </p>
          <dl className="mt-6 space-y-6">
            {(["operational", "withdrawn"] as Outcome[]).map((k) => (
              <div key={k} className="grid grid-cols-[110px_1fr] gap-4">
                <dt className="font-display text-[40px] leading-none font-semibold">{Math.round(100 * s[k].auc)}%</dt>
                <dd>
                  <span className="font-medium">{k === "operational" ? "Reaching operation" : "Withdrawing"}</span>:{" "}
                  {s[k].label}. Across test years it ranged from {Math.round(100 * s[k].auc_min)}% to{" "}
                  {Math.round(100 * s[k].auc_max)}% ({int(s[k].cases)} cases among {int(s[k].n)} projects).
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">The past-error range</h3>
          <p className="mt-3 max-w-[36rem]">
            For each of {origins.length} past test years ({origins[0].origin}–{origins.at(-1)!.origin} entrants), the
            model&apos;s average 3-year prediction was compared with what happened, and its curves were redrawn with
            that error. The band shows the spread. It is not a confidence interval.{" "}
            {bandCheckText(ctx.past_error_range.final_test_check)}
          </p>
        </div>

        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">What the model is</h3>
          <p className="mt-3 max-w-[36rem]">
            Two cause-specific random survival forests (one for reaching operation, one for withdrawing), trained on{" "}
            {int(ctx.trained_on_rows)} projects in the CAISO, MISO, PJM and SPP queues that entered from 2010 on, with
            outcomes as of {longDate(ctx.outcomes_as_of)}. It sees only what was known on the day a project entered:
            size, technology and storage, grid operator, state, and how crowded the county and state queues were.
            Explanations are exact Shapley values over those seven groups.
          </p>
        </div>
      </div>

      <div className="mt-14 border-t border-rule pt-8">
        <h3 className="font-display text-[28px] leading-tight font-semibold">Limits</h3>
        <ul className="mt-4 grid max-w-[60rem] gap-x-12 gap-y-3 text-[16px] md:grid-cols-2">
          <li>Predictions were checked against real outcomes up to {ctx.evaluated_months} months only.</li>
          <li>
            The deployed model is refit on every project up to the end of 2025, so its own accuracy can only be
            checked as those projects age, over the next 3 to 5 years.
          </li>
          <li>Explanations describe what the model relies on, not what causes withdrawal or completion.</li>
          <li>Other US regions lack the dates the model needs, so they are not covered.</li>
        </ul>
        <p className="mt-8 flex flex-wrap gap-x-8 gap-y-2 font-medium">
          <a className="text-sodium hover:underline" href={MODEL_CARD}>
            Read the model card
          </a>
          <a className="text-sodium hover:underline" href={REPO}>
            Source code and evaluation
          </a>
        </p>
      </div>
    </div>
  );
}

export function Footer({ site }: { site: Site }) {
  const a = site.context.data_attribution;
  return (
    <footer className="mt-24 border-t border-rule">
      <div className="mx-auto max-w-[1200px] px-6 py-10 text-[14px] text-muted md:px-10">
        <p className="max-w-[60rem]">
          Data:{" "}
          <a className="underline hover:text-sodium" href={a.source}>
            Queued Up
          </a>
          , Lawrence Berkeley National Laboratory and GridTracker,{" "}
          <a className="underline hover:text-sodium" href={a.license}>
            CC BY 4.0
          </a>
          . {a.changes} County and state shapes: US Census Bureau. World land: Natural Earth.
        </p>
        <p className="mt-3">
          Outcomes as of {longDate(site.context.outcomes_as_of)}.{" "}
          <a className="underline hover:text-sodium" href={MODEL_CARD}>
            Model card
          </a>
          .{" "}
          <a className="underline hover:text-sodium" href={REPO}>
            Source code
          </a>
          .
        </p>
      </div>
    </footer>
  );
}
