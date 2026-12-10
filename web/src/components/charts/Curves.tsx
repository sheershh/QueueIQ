"use client";

// Month-by-month cumulative incidence of each outcome, with the past-error band, the observed
// rate of the latest fully followed cohort, and the horizon beyond which nothing was checked.
import { scaleLinear } from "d3-scale";
import { area, line } from "d3-shape";
import { useState } from "react";
import { OUTCOME_LABELS, pct, span } from "@/lib/format";
import type { ExplainKey, Outcome, Prediction, Site } from "@/lib/types";
import { useWidth } from "./useWidth";
import { C } from "@/lib/palette";

const COLOR: Record<Outcome, string> = { withdrawn: C.withdrawn, operational: C.operational };
const ORDER: Outcome[] = ["withdrawn", "operational"];
const RING: Record<ExplainKey, { outcome: Outcome; month: number }> = {
  withdrawn_3y: { outcome: "withdrawn", month: 36 },
  operational_5y: { outcome: "operational", month: 60 },
};
const M = { top: 34, bottom: 40, left: 46 };
const H = 340;

export default function Curves({
  pred,
  observed,
  evaluatedMonths,
}: {
  pred: Prediction;
  observed: Site["context"]["observed_reference"];
  evaluatedMonths: number;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const wide = width >= 600; // narrow screens drop the end labels (the legend above names the lines)
  const right = wide ? 205 : 12;
  const months = [0, ...pred.months];
  const series = (k: Outcome, f: "model" | "low" | "high") => [0, ...pred.curves[k][f]];
  const top = Math.max(...ORDER.map((k) => Math.max(...pred.curves[k].high)), 0.1);
  const x = scaleLinear().domain([0, months.at(-1)!]).range([M.left, Math.max(width - right, M.left + 100)]);
  const y = scaleLinear().domain([0, Math.min(1, Math.ceil(top * 10) / 10)]).range([H - M.bottom, M.top]).nice();
  const ticks = y.ticks(5);

  const move = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = Math.round(x.invert(e.clientX - r.left + M.left));
    setHover(Math.min(Math.max(m, 1), months.at(-1)!));
  };

  const last = months.length - 1;
  return (
    <div ref={box} className="relative">
      <svg width={width} height={H} role="img" aria-label="Chance of each outcome by months since entering the queue, with past-error ranges">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={x(months.at(-1)!)} y1={y(t)} y2={y(t)} stroke={C.rule} />
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={13} fill={C.muted}>
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        <rect
          x={x(evaluatedMonths)}
          y={M.top}
          width={x(months.at(-1)!) - x(evaluatedMonths)}
          height={H - M.bottom - M.top}
          fill={C.unchecked}
        />
        <text x={x(evaluatedMonths) + 6} y={M.top - 10} fontSize={13} fill={C.muted}>
          {wide ? "Not checked against real outcomes" : "Not checked"}
        </text>
        {Array.from({ length: months.at(-1)! / 12 + 1 }, (_, i) => i * 12).map((m) => (
          <text key={m} x={x(m)} y={H - M.bottom + 22} textAnchor="middle" fontSize={13} fill={C.muted}>
            {m / 12}
          </text>
        ))}
        <text x={M.left} y={H - 2} fontSize={13} fill={C.muted}>
          Years since entering the queue
        </text>
        <line x1={M.left} x2={x(months.at(-1)!)} y1={y(0)} y2={y(0)} stroke={C.axis} />

        {ORDER.map((k) => {
          const lo = series(k, "low");
          const hi = series(k, "high");
          const band = area<number>()
            .x((m) => x(m))
            .y0((_, i) => y(lo[i]))
            .y1((_, i) => y(hi[i]));
          const mid = series(k, "model");
          const path = line<number>()
            .x((m) => x(m))
            .y((_, i) => y(mid[i]));
          return (
            <g key={k}>
              <path d={band(months) ?? ""} fill={COLOR[k]} fillOpacity={0.16} />
              <path d={path(months) ?? ""} fill="none" stroke={COLOR[k]} strokeWidth={2} />
              {wide && (
                <>
                  <line x1={x(months[last]) + 6} x2={x(months[last]) + 20} y1={y(mid[last])} y2={y(mid[last])} stroke={COLOR[k]} strokeWidth={2} />
                  <text x={x(months[last]) + 24} y={y(mid[last])} dy="0.32em" fontSize={14} fill={C.ink}>
                    {OUTCOME_LABELS[k]} {pct(mid[last])}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {(Object.keys(RING) as ExplainKey[]).map((key) => {
          const r = RING[key];
          return (
            <circle
              key={key}
              cx={x(r.month)}
              cy={y(observed[key].observed)}
              r={6}
              fill={C.panel}
              stroke={COLOR[r.outcome]}
              strokeWidth={2.5}
            >
              <title>
                Observed for {observed[key].cohort} entrants: {pct(observed[key].observed)}
              </title>
            </circle>
          );
        })}

        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={H - M.bottom} stroke={C.ink} strokeOpacity={0.4} />
            {ORDER.map((k) => (
              <circle key={k} cx={x(hover)} cy={y(pred.curves[k].model[hover - 1])} r={4.5} fill={COLOR[k]} stroke={C.panel} strokeWidth={2} />
            ))}
          </g>
        )}
        <rect
          x={M.left}
          y={M.top}
          width={Math.max(x(months.at(-1)!) - M.left, 0)}
          height={H - M.bottom - M.top}
          fill="transparent"
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 w-[230px] rounded-md border border-rule bg-raised px-3 py-2 text-[14px] leading-snug text-ink shadow-lg"
          style={{ left: Math.min(x(hover) + 14, width - 240) }}
        >
          <div className="font-medium">
            Month {hover} ({(hover / 12).toFixed(1)} years)
          </div>
          {ORDER.map((k) => (
            <div key={k} className="mt-1 flex items-start gap-2">
              <i className="mt-[7px] block h-[3px] w-3 shrink-0" style={{ background: COLOR[k] }} />
              <span>
                {OUTCOME_LABELS[k]} {pct(pred.curves[k].model[hover - 1])}
                <span className="block text-muted">
                  Past-error range {span(pred.curves[k].low[hover - 1], pred.curves[k].high[hover - 1])}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
