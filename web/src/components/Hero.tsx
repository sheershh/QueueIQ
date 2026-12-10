"use client";

// The opening figure: one square per real project in the latest cohort with five years of
// follow-up. They enter the queue together, then sort into what had happened to each of them
// five years later. Counts come from src/data/site.json (scripts/site_data.py).
import { useCallback, useEffect, useRef, useState } from "react";
import { GRID_LABELS, GRID_ORDER, int, shareText } from "@/lib/format";
import type { GridKey, Site } from "@/lib/types";

type Rgb = [number, number, number];
const ENTERED: Rgb = [92, 103, 98];
const COLORS: Record<GridKey, Rgb> = {
  withdrawn: [235, 104, 52],
  operational: [42, 120, 214],
  waiting: [185, 184, 176],
};
const LABEL_H = 34; // px above each block for its label
const GAP_ROWS = 1.6;

// Timeline (ms)
const ENTER = 900;
const HOLD = 700;
const MOVE = 1300;
const SPREAD = 750;

interface Layout {
  width: number;
  height: number;
  size: number;
  start: Float32Array;
  end: Float32Array;
  group: Uint8Array;
  enterDelay: Float32Array;
  moveDelay: Float32Array;
  labels: { key: GridKey; top: number }[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeLayout(width: number, counts: Record<GridKey, number>): Layout {
  const n = GRID_ORDER.reduce((s, k) => s + counts[k], 0);
  const cols = width >= 700 ? 100 : width >= 480 ? 80 : 60; // keeps the figure about one screen tall
  const pitch = width / cols;
  const rand = mulberry32(2017);
  const group = new Uint8Array(n);
  let i = 0;
  GRID_ORDER.forEach((k, g) => {
    for (let j = 0; j < counts[k]; j++) group[i++] = g;
  });
  for (let a = n - 1; a > 0; a--) {
    const b = Math.floor(rand() * (a + 1));
    [group[a], group[b]] = [group[b], group[a]];
  }
  const start = new Float32Array(2 * n);
  const end = new Float32Array(2 * n);
  const enterDelay = new Float32Array(n);
  const moveDelay = new Float32Array(n);
  const startRows = Math.ceil(n / cols);
  for (let d = 0; d < n; d++) {
    const row = Math.floor(d / cols);
    start[2 * d] = (d % cols) * pitch;
    start[2 * d + 1] = LABEL_H + row * pitch;
    enterDelay[d] = (row / startRows) * (ENTER - 250) + rand() * 120;
  }
  const labels: Layout["labels"] = [];
  const tops: number[] = [];
  let top = 0;
  GRID_ORDER.forEach((k) => {
    labels.push({ key: k, top });
    tops.push(top + LABEL_H);
    top += LABEL_H + Math.ceil(counts[k] / cols) * pitch + GAP_ROWS * pitch;
  });
  const endHeight = top - GAP_ROWS * pitch;
  const seen = [0, 0, 0];
  for (let d = 0; d < n; d++) {
    const g = group[d];
    const k = seen[g]++;
    const row = Math.floor(k / cols);
    end[2 * d] = (k % cols) * pitch;
    end[2 * d + 1] = tops[g] + row * pitch;
    moveDelay[d] = (end[2 * d + 1] / endHeight) * (SPREAD * 0.7) + rand() * SPREAD * 0.3;
  }
  return {
    width,
    height: Math.ceil(Math.max(endHeight, LABEL_H + startRows * pitch)),
    size: Math.max(1.5, pitch * 0.74),
    start,
    end,
    group,
    enterDelay,
    moveDelay,
    labels,
  };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export default function Hero({ hero, trainedOn }: { hero: Site["hero"]; trainedOn: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [lay, setLay] = useState<Layout | null>(null);
  const [phase, setPhase] = useState<"entered" | "sorted">("entered");
  const [run, setRun] = useState(0);
  const { counts, n, years } = hero;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.floor(e.contentRect.width);
      setLay((old) => (old && old.width === w ? old : makeLayout(w, counts)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [counts]);

  const draw = useCallback(
    (t: number) => {
      const c = canvas.current;
      if (!c || !lay) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(lay.width * dpr)) {
        c.width = Math.round(lay.width * dpr);
        c.height = Math.round(lay.height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, lay.width, lay.height);
      const s = lay.size;
      for (let d = 0; d < lay.group.length; d++) {
        const a = clamp01((t - lay.enterDelay[d]) / 250);
        if (a <= 0) continue;
        const m = ease(clamp01((t - ENTER - HOLD - lay.moveDelay[d]) / MOVE));
        const x = lay.start[2 * d] + (lay.end[2 * d] - lay.start[2 * d]) * m;
        const y = lay.start[2 * d + 1] + (lay.end[2 * d + 1] - lay.start[2 * d + 1]) * m;
        const to = COLORS[GRID_ORDER[lay.group[d]]];
        const r = Math.round(ENTERED[0] + (to[0] - ENTERED[0]) * m);
        const g = Math.round(ENTERED[1] + (to[1] - ENTERED[1]) * m);
        const b = Math.round(ENTERED[2] + (to[2] - ENTERED[2]) * m);
        ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
        ctx.fillRect(x, y, s, s);
      }
    },
    [lay],
  );

  useEffect(() => {
    if (!lay) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const total = ENTER + HOLD + SPREAD + MOVE;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = reduce ? total : now - t0;
      draw(t);
      setPhase(t > ENTER + HOLD ? "sorted" : "entered");
      if (t < total) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lay, draw, run]);

  const summary = GRID_ORDER.map((k) => `${int(counts[k])} ${GRID_LABELS[k].toLowerCase()}`).join(", ");

  return (
    <section className="mx-auto grid max-w-[1200px] gap-x-16 gap-y-10 px-6 pt-10 pb-20 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:px-10 md:pt-16">
      <div className="max-w-[34rem] self-center">
        <h1 className="font-display text-[44px] leading-[1.02] font-semibold tracking-[-0.01em] md:text-[64px]">
          Five years after asking to connect, most had given up.
        </h1>
        <p className="mt-6 text-[19px] leading-relaxed text-ink">
          Of the {int(n)} power projects that asked to join the {hero.isos.slice(0, -1).join(", ")} and{" "}
          {hero.isos.at(-1)} grids in {years[0]}–{years[1]}, {int(counts.withdrawn)} had withdrawn within
          five years. {int(counts.operational)} were running. {int(counts.waiting)} were still waiting.
        </p>
        <p className="mt-4 text-muted">
          QueueIQ shows what happened to past projects like yours, and how a survival model trained on{" "}
          {int(trainedOn)} of them ranks a new one against recent entrants.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <a
            href="#check"
            className="rounded-md bg-teal px-5 py-3 font-medium text-white transition-colors hover:bg-teal-deep"
          >
            Check a project
          </a>
          <a href="#method" className="font-medium text-teal underline-offset-4 hover:underline">
            How sure is this?
          </a>
        </div>
      </div>

      <figure className="min-w-0">
        <figcaption className="mb-3 flex items-baseline justify-between gap-4 text-[15px] text-muted">
          <span aria-live="polite">
            {phase === "entered"
              ? `${int(n)} projects enter the queue, ${years[0]}–${years[1]}`
              : "The same projects, five years after entering"}
          </span>
          <button
            type="button"
            onClick={() => setRun((r) => r + 1)}
            className="shrink-0 font-medium text-teal underline-offset-4 hover:underline"
          >
            Replay
          </button>
        </figcaption>
        <div ref={box} className="relative w-full" style={{ height: lay?.height ?? 520 }}>
          <canvas
            ref={canvas}
            role="img"
            aria-label={`One square per project. Five years after entering: ${summary}.`}
            className="absolute inset-0 h-full w-full"
          />
          {lay?.labels.map(({ key, top }) => (
            <div
              key={key}
              className="absolute left-0 flex items-baseline gap-2 transition-opacity duration-500"
              style={{ top, opacity: phase === "sorted" ? 1 : 0, transitionDelay: "1.1s" }}
            >
              <span className="font-display text-[22px] leading-none font-semibold">
                {int(counts[key])} {GRID_LABELS[key].toLowerCase()}
              </span>
              <span className="text-[15px] text-muted">{shareText(counts[key] / n)}</span>
            </div>
          ))}
          {lay && (
            <div
              className="absolute left-0 transition-opacity duration-300"
              style={{ top: 0, opacity: phase === "entered" ? 1 : 0 }}
            >
              <span className="font-display text-[22px] leading-none font-semibold">{int(n)} entered</span>
            </div>
          )}
        </div>
      </figure>
    </section>
  );
}
