"use client";

// Details under the answer: the model's month-by-month curves, why it ranks the project as it
// does (fetched only when opened: it is the one slow request), and a shortlist of setups.
import { useEffect, useState } from "react";
import { getJSON, projectQuery } from "@/lib/api";
import {
  bandCheckText,
  describeProject,
  pct,
  rangeNumbers,
  STAT_HELP,
  STAT_LABELS,
  statValue,
  uniqueName,
} from "@/lib/format";
import type { Explanation, ExplainKey, Prediction, Project, Site } from "@/lib/types";
import { useApi } from "@/lib/useApi";
import Compare from "./charts/Compare";
import Contributions from "./charts/Contributions";
import Curves from "./charts/Curves";

type Tab = "curves" | "why" | "shortlist";
const TABS: { id: Tab; label: string }[] = [
  { id: "curves", label: "Month by month" },
  { id: "why", label: "Why this ranking" },
  { id: "shortlist", label: "Shortlist" },
];
const RULE = { withdrawn: "border-withdrawn", operational: "border-operational", queue: "border-ink" } as const;

export default function Details({
  site,
  project,
  query,
  pred,
}: {
  site: Site;
  project: Project | null;
  query: string | null;
  pred?: Prediction;
}) {
  const [tab, setTab] = useState<Tab>("curves");
  return (
    <section className="mt-16 border-t border-rule pt-8" aria-label="Details">
      <div role="tablist" aria-label="Details" className="flex gap-x-5 overflow-x-auto border-b border-rule sm:gap-x-8">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`-mb-px shrink-0 border-b-[3px] pb-3 font-display text-[17px] font-semibold whitespace-nowrap transition-colors sm:text-[22px] ${
              tab === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-8">
        {tab === "curves" && <CurvesTab site={site} pred={pred} />}
        {tab === "why" && <WhyTab site={site} query={query} />}
        {tab === "shortlist" && <Shortlist site={site} project={project} />}
      </div>
    </section>
  );
}

function CurvesTab({ site, pred }: { site: Site; pred?: Prediction }) {
  const [table, setTable] = useState(false);
  if (!pred) return <p className="text-muted">Describe a project above to see its curves.</p>;
  const ctx = site.context;
  return (
    <div>
      <p className="max-w-[46rem]">
        The model&apos;s month-by-month chance of each outcome, with the range its past errors imply. Use these
        for comparing setups, not as odds.
      </p>
      <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
        <li className="flex items-center gap-2">
          <i className="block h-[3px] w-5 bg-withdrawn" />
          Withdrawn
        </li>
        <li className="flex items-center gap-2">
          <i className="block h-[3px] w-5 bg-operational" />
          Reached operation
        </li>
        <li className="flex items-center gap-2">
          <i className="block h-3 w-5 bg-withdrawn/20" />
          Past-error range
        </li>
        <li className="flex items-center gap-2">
          <i className="block h-3 w-3 rounded-full border-2 border-ink" />
          Observed rate, latest fully followed cohort
        </li>
      </ul>
      <div className="mt-4">
        <Curves pred={pred} observed={ctx.observed_reference} evaluatedMonths={ctx.evaluated_months} />
      </div>
      {pred.county.assumed && (
        <p className="mt-2 text-[15px] text-muted">
          County assumed: {pred.county.name}, the county in {pred.project.state} with the most past requests.
        </p>
      )}
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {pred.headline.map((h) => (
          <div key={h.key} className={`border-t-[3px] pt-3 ${RULE[h.outcome ?? "queue"]}`}>
            <div className="text-[15px] text-muted" title={STAT_HELP[h.key]}>
              {STAT_LABELS[h.key]}
            </div>
            <div className="font-display text-[36px] leading-tight font-semibold">{statValue(h)}</div>
            <div className="text-[14px] text-muted">Past-error range {rangeNumbers(h)}</div>
          </div>
        ))}
      </div>
      <p className="mt-8 max-w-[52rem] border-l-[3px] border-caution pl-4 text-[15px]">
        {ctx.calibration_warning} {bandCheckText(ctx.past_error_range.final_test_check)}
      </p>
      <button type="button" className="mt-6 font-medium text-sodium hover:underline" onClick={() => setTable((t) => !t)}>
        {table ? "Hide the table" : "Show the curves as a table"}
      </button>
      {table && (
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-[640px] text-left text-[15px]">
            <thead className="text-muted">
              <tr>
                <th className="py-2 pr-6 font-medium">Months since entry</th>
                <th className="py-2 pr-6 font-medium">Withdrawn</th>
                <th className="py-2 pr-6 font-medium">Past-error range</th>
                <th className="py-2 pr-6 font-medium">Reached operation</th>
                <th className="py-2 font-medium">Past-error range</th>
              </tr>
            </thead>
            <tbody>
              {pred.months
                .filter((m) => m % 6 === 0)
                .map((m) => (
                  <tr key={m} className="border-t border-rule-soft">
                    <td className="py-1 pr-6">{m}</td>
                    <td className="py-1 pr-6">{pct(pred.curves.withdrawn.model[m - 1])}</td>
                    <td className="py-1 pr-6">
                      {pct(pred.curves.withdrawn.low[m - 1])}–{pct(pred.curves.withdrawn.high[m - 1])}
                    </td>
                    <td className="py-1 pr-6">{pct(pred.curves.operational.model[m - 1])}</td>
                    <td className="py-1">
                      {pct(pred.curves.operational.low[m - 1])}–{pct(pred.curves.operational.high[m - 1])}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function WhyTab({ site, query }: { site: Site; query: string | null }) {
  const ex = useApi<Explanation>(query ? `/api/v1/explain?${query}` : null);
  const ctx = site.context;
  if (!query) return <p className="text-muted">Describe a project above to see why.</p>;
  if (ex.error) return <p role="alert">{ex.error.join(" ")}</p>;
  if (!ex.data) return <p className="text-muted">Working out the explanation. This takes a second or two.</p>;
  const data = ex.data;
  return (
    <div className={ex.loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
      <p className="max-w-[46rem]">
        Each bar shows how many percentage points a group of features moves this project&apos;s prediction, compared
        with the model&apos;s average prediction for {ctx.background_years[0]}–{ctx.background_years[1]} entrants. This
        is what the model relies on, not proof of cause.
      </p>
      <div className="mt-8 grid gap-12 lg:grid-cols-2">
        {(Object.keys(data.targets) as ExplainKey[]).map((key) => {
          const t = data.targets[key];
          const ref = ctx.observed_reference[key];
          return (
            <div key={key}>
              <h4 className="font-display text-[26px] leading-tight font-semibold">
                {STAT_LABELS[key]}: {pct(t.prediction)}
              </h4>
              <p className="mt-1 text-[15px] text-muted">
                Model average for recent entrants {pct(t.baseline)}. Observed for {ref.cohort} entrants{" "}
                {pct(ref.observed)}.
              </p>
              <div className="mt-4">
                <Contributions t={t} />
              </div>
              <p className="mt-3 text-[15px]">{data.drivers[key]}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const STORE = "queueiq.shortlist";

function Shortlist({ site, project }: { site: Site; project: Project | null }) {
  const max = site.options.max_compare;
  const [saved, setSaved] = useState<Project[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? "[]");
    } catch {
      return []; // storage unavailable: start empty
    }
  });
  const [name, setName] = useState("Project A");
  const [preds, setPreds] = useState<Prediction[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all(saved.map((p) => getJSON<Prediction>(`/api/v1/predict?${projectQuery(p)}`))).then(
      (r) => live && (setPreds(r), setFailed(false)),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [saved]);

  const store = (next: Project[]) => {
    setSaved(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      /* not persisted; still shown */
    }
  };
  const add = () => {
    if (!project) return;
    const label = uniqueName(name.trim() || "Project", saved.map((p) => p.name ?? ""));
    store([...saved, { ...project, name: label }]);
    setName(`Project ${String.fromCharCode(65 + Math.min(saved.length + 1, 25))}`);
  };
  const full = saved.length >= max;
  const ready = preds && preds.length === saved.length;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="mb-2 block text-[15px] text-muted">Name for this setup</span>
          <input
            className="w-56 rounded-md border border-rule bg-panel px-3 py-2"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={add}
          disabled={!project || full}
          className="rounded-md bg-ink px-4 py-2 font-medium text-paper transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Add to shortlist
        </button>
        {full && <span className="text-[15px] text-muted">Up to {max} setups.</span>}
      </div>
      {saved.length === 0 && (
        <p className="mt-6 max-w-[40rem] text-muted">
          Nothing shortlisted yet. Add this setup, change one thing (technology, size, county) and add it again to
          see them side by side.
        </p>
      )}
      {failed && <p role="alert" className="mt-6">Could not load the shortlist. Check your connection and try again.</p>}
      {saved.length > 0 && ready && (
        <>
          <div className="mt-8 grid gap-10 lg:grid-cols-2">
            <Compare
              title={STAT_LABELS.withdrawn_3y}
              outcome="withdrawn"
              rows={saved.map((p, i) => ({ name: p.name ?? "", h: preds[i].headline.find((h) => h.key === "withdrawn_3y")! }))}
            />
            <Compare
              title={STAT_LABELS.operational_5y}
              outcome="operational"
              rows={saved.map((p, i) => ({ name: p.name ?? "", h: preds[i].headline.find((h) => h.key === "operational_5y")! }))}
            />
          </div>
          <p className="mt-2 text-[14px] text-muted">Dot: model. Line: past-error range.</p>
          <ul className="mt-6 divide-y divide-rule-soft border-y border-rule-soft">
            {saved.map((p, i) => (
              <li key={p.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="font-medium">{p.name}</span>:{" "}
                  {describeProject({ ...p, countyName: preds[i].county.key === "unknown" ? undefined : `${preds[i].county.name} County` })}
                </span>
                <button
                  type="button"
                  className="text-[15px] font-medium text-sodium hover:underline"
                  onClick={() => store(saved.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
