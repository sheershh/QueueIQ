"use client";

// The tool, top to bottom: where (3D county map, or lists), what (technology, size, storage),
// then the answer: real outcomes of comparable past projects first, and the model's ranking of
// this project against recent entrants beside it (decisions D-057, D-058), then the details.
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { projectQuery } from "@/lib/api";
import {
  historySentence,
  int,
  OTHER_FUELS,
  plural,
  shareText,
  TECH_LABELS,
} from "@/lib/format";
import { loadMapData, type MapData, RAMP } from "@/lib/geo";
import type { Comparable, Fuel, Percentiles, Prediction, Project, Site } from "@/lib/types";
import { useApi, useDebounced } from "@/lib/useApi";
import OutcomeGrid from "./charts/OutcomeGrid";
import PercentileTrack from "./charts/PercentileTrack";
import Details from "./Details";

const MapPicker = dynamic(() => import("./MapPicker"), {
  ssr: false,
  loading: () => <MapPlaceholder text="Loading the map" />,
});

const PRESETS = [50, 150, 500];

function MapPlaceholder({ text }: { text: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center rounded-lg bg-panel text-muted">{text}</div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  format = (v) => v,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  format?: (v: T) => string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-[15px] text-muted">{label}</legend>
      <div className="inline-flex flex-wrap rounded-md border border-rule bg-panel p-[3px]">
        {options.map((o) => (
          <label
            key={o}
            className={`cursor-pointer rounded-[5px] px-3 py-[6px] text-[15px] font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sodium ${
              o === value ? "bg-ink text-paper" : "text-ink hover:bg-ink/10"
            }`}
          >
            <input type="radio" className="sr-only" checked={o === value} onChange={() => onChange(o)} />
            {format(o)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function shortWarning(site: Site): string {
  const wd = site.context.phase5_final_test_calibration.withdrawn;
  const years = site.context.past_error_range.final_test_check.test_years.join("–");
  return (
    `The model's own percentages run high on recent projects: for ${years} entrants it predicted ` +
    `${Math.round(100 * wd.predicted)}% would withdraw within 3 years, and ${Math.round(100 * wd.observed)}% did. ` +
    "That is why the main answer uses real outcomes, and the model only ranks this project against others."
  );
}

export default function Tool({ site }: { site: Site }) {
  const o = site.options;
  const [iso, setIso] = useState("PJM");
  const [state, setStateCode] = useState(o.largest_state.PJM);
  const [county, setCounty] = useState<string | null>(null);
  const [fuel, setFuel] = useState<Fuel>("solar");
  const [capText, setCapText] = useState("150");
  const [storage, setStorage] = useState(false);
  const [horizon, setHorizon] = useState<"36" | "60">("36");
  const [map, setMap] = useState<MapData | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    loadMapData().then(setMap, () => setMapFailed(true));
  }, []);

  const capSettled = useDebounced(capText, 350);
  const cap = Number(capSettled);
  const capProblem =
    capSettled.trim() === "" || !Number.isFinite(cap) || cap <= 0
      ? "Capacity must be greater than 0 MW."
      : cap > o.capacity_mw.max
        ? `Capacity must be at most ${int(o.capacity_mw.max)} MW, the largest project the model was trained on.`
        : null;

  const project: Project | null = useMemo(
    () =>
      capProblem
        ? null
        : { iso, state, county, fuel, capacity_mw: cap, storage: fuel !== "battery" && storage },
    [capProblem, iso, state, county, fuel, cap, storage],
  );
  const q = project ? projectQuery(project) : null;
  const pred = useApi<Prediction>(q ? `/api/v1/predict?${q}` : null);
  const comp = useApi<Record<"36" | "60", Comparable>>(q ? `/api/v1/comparable?${q}` : null);
  const ranks = useApi<Percentiles>(q ? `/api/v1/percentiles?${q}` : null);
  const problems = capProblem ? [capProblem] : (pred.error ?? comp.error ?? ranks.error);

  const isoFor = (st: string, prev: string) => (o.state_isos[st].includes(prev) ? prev : o.state_isos[st][0]);
  const selectCounty = (key: string, st: string) => {
    if (!o.state_isos[st]) return;
    setStateCode(st);
    setCounty(key);
    setIso((prev) => isoFor(st, prev));
  };
  const selectState = (st: string) => {
    setStateCode(st);
    setCounty(null);
    setIso((prev) => isoFor(st, prev));
  };

  const counties = o.counties[state] ?? [];
  const assumedKey = !county && pred.data?.project.state === state ? pred.data.county.key : null;
  const shownKey = county ?? assumedKey;
  const crowd = shownKey ? map?.byKey.get(shownKey) : undefined;
  const placeName =
    county === o.unknown_county_key
      ? `County not recorded, ${state}`
      : `${county ? (counties.find((c) => c.key === county)?.name ?? county) : o.county_when_empty[state]} County, ${state}`;
  const isos = o.state_isos[state];

  return (
    <div className="mx-auto max-w-[1200px] px-6 md:px-10">
      <h1 className="text-[44px] leading-[1.04] font-medium tracking-[-0.035em] md:text-[64px]">Check a project</h1>
      <p className="mt-4 max-w-[42rem] text-[18px] text-ink/75">
        Pick a county on the map, then describe the project. The answer updates as you change it.
      </p>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
        <div>
          <div className="h-[320px] sm:h-[400px] md:h-[500px]">
            {map ? (
              <MapPicker data={map} state={state} county={county} assumedKey={assumedKey} onSelect={selectCounty} />
            ) : (
              <MapPlaceholder text={mapFailed ? "The map could not load. Choose from the lists instead." : "Loading the map"} />
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
            <span>Height: requests filed in the county in the five years before 2026.</span>
            <span className="inline-flex flex-wrap items-center gap-x-2">
              Color: share already withdrawn,
              <span className="inline-flex items-center gap-2">
                low
                <span className="inline-flex">
                  {RAMP.map((c) => (
                    <i key={c} className="block h-3 w-4" style={{ background: c }} />
                  ))}
                </span>
                high.
              </span>
            </span>
            <span>Drag to rotate, click a county to choose it.</span>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <div className="text-[15px] text-muted">Selected place</div>
            <div className="font-display text-[30px] leading-tight font-semibold">{placeName}</div>
            {county === null && (
              <p className="mt-1 text-[15px] text-muted">
                Not chosen yet: this is the county in {state} with the most past requests. Click the map to pick another.
              </p>
            )}
            {crowd && (
              <p className="mt-1 text-[15px]">
                {plural(crowd.requests, "request")} filed here in the five years before 2026
                {crowd.share === null ? "." : `, ${shareText(crowd.share)} of them already withdrawn.`}
              </p>
            )}
          </div>
          {isos.length > 1 ? (
            <Segmented
              label={`${state} is served by more than one grid operator`}
              value={iso}
              options={isos}
              onChange={setIso}
            />
          ) : (
            <p className="text-[15px]">
              <span className="text-muted">Grid operator:</span> {isos[0]}
            </p>
          )}
          <details className="group rounded-md border border-rule bg-panel px-4 py-3">
            <summary className="cursor-pointer font-medium text-sodium">Choose from a list instead</summary>
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="text-[15px] text-muted">State</span>
                <select
                  className="mt-1 block w-full rounded-md border border-rule bg-panel px-3 py-2"
                  value={state}
                  onChange={(e) => selectState(e.target.value)}
                >
                  {Object.keys(o.state_isos)
                    .sort()
                    .map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[15px] text-muted">County</span>
                <select
                  className="mt-1 block w-full rounded-md border border-rule bg-panel px-3 py-2"
                  value={county ?? ""}
                  onChange={(e) => setCounty(e.target.value || null)}
                >
                  <option value="">Not chosen (busiest county assumed)</option>
                  {counties.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                  <option value={o.unknown_county_key}>Not recorded</option>
                </select>
              </label>
            </div>
          </details>
        </div>
      </div>

      <div className="mt-12 grid gap-8 border-t border-rule pt-8 md:grid-cols-[auto_auto_1fr] md:gap-12">
        <div>
          <Segmented label="Technology" value={fuel} options={o.fuels} onChange={setFuel} format={(f) => TECH_LABELS[f]} />
          {fuel === "other" && <p className="mt-2 text-[14px] text-muted">{OTHER_FUELS}</p>}
        </div>
        <div>
          <label htmlFor="capacity" className="mb-2 block text-[15px] text-muted">
            Capacity (MW)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="capacity"
              inputMode="decimal"
              className="w-28 rounded-md border border-rule bg-panel px-3 py-[7px] text-[17px]"
              value={capText}
              onChange={(e) => setCapText(e.target.value)}
              aria-invalid={capProblem !== null}
            />
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setCapText(String(p))}
                className={`rounded-md border px-3 py-[7px] text-[15px] font-medium transition-colors ${
                  capText === String(p) ? "border-ink bg-ink/10 text-ink" : "border-rule bg-panel hover:bg-ink/10"
                }`}
              >
                {p} MW
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-2 block text-[15px] text-muted">Storage</span>
          <label className={`inline-flex items-center gap-3 ${fuel === "battery" ? "opacity-50" : "cursor-pointer"}`}>
            <input
              type="checkbox"
              role="switch"
              className="peer sr-only"
              checked={fuel !== "battery" && storage}
              disabled={fuel === "battery"}
              onChange={(e) => setStorage(e.target.checked)}
            />
            <span className="relative h-6 w-11 rounded-full bg-rule transition-colors peer-checked:bg-ink peer-focus-visible:outline-2 peer-focus-visible:outline-sodium after:absolute after:top-[3px] after:left-[3px] after:h-[18px] after:w-[18px] after:rounded-full after:bg-ink after:transition-transform peer-checked:after:bg-paper peer-checked:after:translate-x-5" />
            <span className="text-[15px]">
              {fuel === "battery" ? "A battery project is storage by definition" : "Paired with battery storage"}
            </span>
          </label>
        </div>
      </div>

      {problems && (
        <div role="alert" className="mt-6 rounded-md border border-withdrawn/40 bg-withdrawn/10 px-4 py-3 text-[15px]">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      <div className={`mt-12 grid gap-12 md:grid-cols-2 ${pred.loading ? "opacity-70" : ""} transition-opacity`}>
        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">What happened to comparable past projects</h3>
          <p className="mt-1 text-[15px] text-muted">Real outcomes from the queue data, not model output.</p>
          <div className="mt-4">
            <Segmented
              label="Time after entering the queue"
              value={horizon}
              options={["36", "60"] as const}
              onChange={setHorizon}
              format={(h) => `Within ${Number(h) / 12} years`}
            />
          </div>
          {comp.data && (
            <>
              <p className="mt-4 max-w-[34rem] text-[19px] leading-snug">{historySentence(comp.data[horizon], iso, fuel)}</p>
              <div className="mt-5">
                <OutcomeGrid c={comp.data[horizon]} />
              </div>
            </>
          )}
        </div>
        <div>
          <h3 className="font-display text-[28px] leading-tight font-semibold">How the model ranks this project</h3>
          <p className="mt-1 text-[15px] text-muted">
            Against {int(site.percentile_reference.n)} projects that entered in {site.percentile_reference.years[0]}–
            {site.percentile_reference.years[1]}.
          </p>
          {ranks.data && (
            <div className="mt-6 space-y-8">
              <PercentileTrack
                label="Chance of reaching operation within 3 years"
                evidenceLabel="Reaching operation"
                t={ranks.data.targets.operational_3y}
                years={ranks.data.reference_years}
              />
              <PercentileTrack
                label="Risk of withdrawing within 3 years"
                evidenceLabel="Withdrawing"
                t={ranks.data.targets.withdrawn_3y}
                years={ranks.data.reference_years}
              />
            </div>
          )}
        </div>
      </div>
      <p className="mt-8 max-w-[52rem] border-l-[3px] border-caution pl-4 text-[15px] text-ink">{shortWarning(site)}</p>

      <Details site={site} project={project} query={q} pred={pred.data} />
    </div>
  );
}
