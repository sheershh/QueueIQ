"use client";

// One headline number for each shortlisted setup: the model's value (dot) and its past-error
// range (line), on a shared scale so setups can be compared directly.
import { scaleLinear } from "d3-scale";
import { useState } from "react";
import { pct, span } from "@/lib/format";
import type { Headline, Outcome } from "@/lib/types";
import { useWidth } from "./useWidth";
import { C } from "@/lib/palette";

const COLOR: Record<Outcome, string> = { withdrawn: C.withdrawn, operational: C.operational };
const ROW = 40;
const LABEL_W = 130;

export default function Compare({
  title,
  outcome,
  rows,
}: {
  title: string;
  outcome: Outcome;
  rows: { name: string; h: Headline }[];
}) {
  const [box, width] = useWidth<HTMLDivElement>(420);
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(...rows.map((r) => Math.max(r.h.high, r.h.model)), 0.05);
  const x = scaleLinear().domain([0, top]).nice().range([LABEL_W, Math.max(width - 24, LABEL_W + 120)]);
  const ticks = x.ticks(4);
  const h = rows.length * ROW + 30;
  return (
    <div ref={box} className="relative">
      <div className="mb-2 font-medium">{title}</div>
      <svg width={width} height={h} role="img" aria-label={`${title} for each shortlisted setup`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={h - 24} stroke={C.rule} />
            <text x={x(t)} y={h - 6} fontSize={13} textAnchor="middle" fill={C.muted}>
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cy = i * ROW + ROW / 2;
          return (
            <g key={r.name} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={0} y={cy - ROW / 2} width={width} height={ROW} fill={hover === i ? C.ruleSoft : "transparent"} />
              <text x={0} y={cy} dy="0.32em" fontSize={15} fill={C.ink}>
                {r.name.length > 16 ? `${r.name.slice(0, 15)}…` : r.name}
              </text>
              <line x1={x(r.h.low)} x2={x(r.h.high)} y1={cy} y2={cy} stroke={COLOR[outcome]} strokeOpacity={0.45} strokeWidth={4} strokeLinecap="round" />
              <circle cx={x(r.h.model)} cy={cy} r={6} fill={COLOR[outcome]} stroke={C.panel} strokeWidth={2} />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-rule bg-raised px-3 py-2 text-[14px] text-ink shadow-lg"
          style={{ top: hover * ROW + ROW + 30, left: LABEL_W }}
        >
          <div className="font-medium">{rows[hover].name}</div>
          <div>
            Model {pct(rows[hover].h.model)}, past-error range {span(rows[hover].h.low, rows[hover].h.high)}
          </div>
        </div>
      )}
    </div>
  );
}
