"use client";

// How many percentage points each feature group moves one prediction, compared with the model's
// average for recent entrants (exact grouped Shapley values). Bars that raise the chance use the
// outcome's color; bars that lower it are neutral grey.
import { scaleLinear } from "d3-scale";
import { useState } from "react";
import type { ExplainTarget } from "@/lib/types";
import { useWidth } from "./useWidth";
import { C } from "@/lib/palette";

const COLOR = { withdrawn: C.withdrawn, operational: C.operational } as const;
const DOWN = C.negative;
const ROW = 46;
const LABEL_W = 150;

export default function Contributions({ t }: { t: ExplainTarget }) {
  const [box, width] = useWidth<HTMLDivElement>(420);
  const [hover, setHover] = useState<number | null>(null);
  const rows = [...t.contributions].sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  const max = Math.max(...rows.map((r) => Math.abs(r.points)), 0.5);
  const x = scaleLinear().domain([-max, max]).range([LABEL_W + 36, Math.max(width - 36, LABEL_W + 140)]);
  const h = rows.length * ROW + 24;
  return (
    <div ref={box} className="relative">
      <svg width={width} height={h} role="img" aria-label={`Feature group contributions to: ${t.label}`}>
        <line x1={x(0)} x2={x(0)} y1={0} y2={h - 20} stroke={C.axis} />
        <text x={x(-max)} y={h - 4} fontSize={13} fill={C.muted}>
          Lowers it
        </text>
        <text x={x(max)} y={h - 4} fontSize={13} fill={C.muted} textAnchor="end">
          Raises it
        </text>
        {rows.map((r, i) => {
          const y0 = i * ROW + 8;
          const up = r.points >= 0;
          const x0 = Math.min(x(0), x(r.points));
          const w = Math.max(Math.abs(x(r.points) - x(0)), 1.5);
          return (
            <g key={r.group} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={0} y={y0 - 6} width={width} height={ROW} fill={hover === i ? C.ruleSoft : "transparent"} />
              <text x={0} y={y0 + 12} fontSize={15} fill={C.ink}>
                {r.group}
              </text>
              <rect x={x0} y={y0 + 2} width={w} height={16} rx={3} fill={up ? COLOR[t.outcome] : DOWN} />
              <text
                x={up ? x(r.points) + 6 : x(r.points) - 6}
                y={y0 + 10}
                dy="0.32em"
                fontSize={14}
                textAnchor={up ? "start" : "end"}
                fill={C.ink}
              >
                {r.points > 0 ? "+" : ""}
                {r.points.toFixed(1)}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute z-10 max-w-[280px] rounded-md border border-rule bg-raised px-3 py-2 text-[14px] leading-snug text-ink shadow-lg"
          style={{ top: hover * ROW + ROW, left: Math.min(LABEL_W, width - 290) }}
        >
          <div className="font-medium">{rows[hover].group}</div>
          <div>This project: {rows[hover].value}</div>
          <div className="text-muted">
            Moves the prediction {rows[hover].points >= 0 ? "up" : "down"} by{" "}
            {Math.abs(rows[hover].points).toFixed(1)} percentage points
          </div>
        </div>
      )}
    </div>
  );
}
