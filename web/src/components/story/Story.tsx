"use client";

// The home page: a scroll-driven descent from orbit to the county queues and back out, told in six
// chapters over the 3D scene. Lenis smooths the scroll, ScrollTrigger turns it into progress (0 to
// 1), and one ticker eases that progress and paints the overlay through refs (no React state per
// frame). With reduced motion there is no smoothing: camera and text jump between chapters.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useRef } from "react";
import { int } from "@/lib/format";
import { RAMP } from "@/lib/geo";
import type { Site } from "@/lib/types";
import { type Chapter, chapters } from "./chapters";
import type { StoryStore } from "./Scene";

const Scene = dynamic(() => import("./Scene"), { ssr: false });

// Shared with the scene; reset whenever the page mounts.
const store: StoryStore = { target: 0, current: 0, reduced: false };

const HOLD = 0.04; // progress either side of a stop where the chapter is fully shown
const FADE = 0.05; // then fades out over this much more
const EASE_RATE = 4.5; // how fast the camera catches up with the scroll, per second

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const ramp = (p: number, a: number, b: number) => smooth((p - a) / (b - a));

function nearest(list: Chapter[], p: number): Chapter {
  return list.reduce((best, c) => (Math.abs(c.stop - p) < Math.abs(best.stop - p) ? c : best), list[0]);
}

export default function Story({ site }: { site: Site }) {
  const list = useMemo(() => chapters(site), [site]);
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const labelText = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const lenisRef = useRef<Lenis | null>(null);

  useGSAP(
    () => {
      gsap.registerPlugin(ScrollTrigger);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      store.reduced = reduced;

      const lenis = reduced ? null : new Lenis({ lerp: 0.1 });
      lenisRef.current = lenis;
      lenis?.on("scroll", ScrollTrigger.update);

      const st = ScrollTrigger.create({
        trigger: track.current,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          store.target = self.progress;
        },
      });
      store.target = st.progress;
      store.current = reduced ? nearest(list, st.progress).still : st.progress;

      let inView = false;
      store.onLabel = (x, y, visible) => {
        inView = visible;
        if (label.current) label.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        // keep the text on screen; the line still points at the column
        const t = labelText.current;
        if (t) {
          const half = t.offsetWidth / 2 + 16;
          const shift = Math.min(Math.max(x, half), window.innerWidth - half) - x;
          t.style.transform = `translateX(${shift.toFixed(1)}px)`;
        }
      };

      const shown = list.map(() => -1);
      const paint = (p: number) => {
        list.forEach((c, i) => {
          const el = items.current[i];
          if (!el) return;
          const v = 1 - smooth((Math.abs(p - c.stop) - HOLD) / FADE);
          if (Math.abs(v - shown[i]) < 0.002) return;
          shown[i] = v;
          const dir = p < c.stop ? 1 : -1; // arrive from below, leave upwards
          el.style.opacity = v.toFixed(3);
          el.style.transform = reduced ? "" : `translate3d(0, ${((1 - v) * 28 * dir).toFixed(1)}px, 0)`;
          el.style.filter = reduced || v > 0.995 ? "" : `blur(${((1 - v) * 10).toFixed(1)}px)`;
          el.style.pointerEvents = v > 0.5 ? "auto" : "none";
        });
        if (bar.current) bar.current.style.transform = `scaleX(${p.toFixed(4)})`;
        if (cue.current) cue.current.style.opacity = (1 - ramp(p, 0.004, 0.035)).toFixed(3);
        if (label.current) {
          const a = ramp(p, 0.33, 0.37) * (1 - ramp(p, 0.45, 0.49)) * (inView ? 1 : 0);
          label.current.style.opacity = a.toFixed(3);
        }
      };

      const tick = (time: number, deltaMs: number) => {
        lenis?.raf(time * 1000);
        if (reduced) {
          store.current = nearest(list, store.target).still;
        } else {
          const k = 1 - Math.exp(-(deltaMs / 1000) * EASE_RATE);
          store.current += (store.target - store.current) * k;
        }
        paint(store.current);
      };
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      paint(store.current);

      return () => {
        gsap.ticker.remove(tick);
        lenis?.destroy();
        lenisRef.current = null;
        store.onLabel = undefined;
      };
    },
    { scope: root, dependencies: [list] },
  );

  // Keyboard users tabbing into the last chapter's links: take them to it so the links are visible.
  const showEnd = () => {
    const el = track.current;
    if (!el) return;
    const top = el.offsetTop + el.offsetHeight - window.innerHeight;
    if (lenisRef.current) lenisRef.current.scrollTo(top, { immediate: true });
    else window.scrollTo({ top });
  };

  const s = site.story;
  return (
    <div ref={root}>
      <a
        href="/check"
        className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-paper focus:not-sr-only focus:fixed focus:top-20 focus:left-5"
      >
        Skip the story and check a project
      </a>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] bg-ink/10">
        <div ref={bar} className="h-full origin-left scale-x-0 bg-ink/80" />
      </div>

      <div ref={track} className="relative h-[650svh]">
        <div className="sticky top-0 h-[100svh] overflow-hidden">
          <div className="absolute inset-0">
            <Scene site={site} store={store} />
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-paper/90 to-transparent" />

          {/* busiest county, placed by the scene every frame */}
          <div ref={label} className="pointer-events-none absolute top-0 left-0 opacity-0" aria-hidden>
            <div className="-translate-x-1/2 -translate-y-full">
              <div ref={labelText} className="text-center">
                <div className="text-[14px] font-semibold whitespace-nowrap">
                  {s.busiest_county.name} County, {s.busiest_county.state}
                </div>
                <div className="text-[13px] whitespace-nowrap text-muted">
                  {int(s.busiest_county.requests)} requests in five years, the most on this map
                </div>
              </div>
              <div className="mx-auto mt-2 h-7 w-px bg-gradient-to-b from-ink/70 to-ink/0" />
            </div>
          </div>

          <ol className="absolute inset-0">
            {list.map((c, i) => (
              <li
                key={c.id}
                ref={(el) => {
                  items.current[i] = el;
                }}
                className={`absolute inset-x-0 bottom-0 px-5 pt-28 pb-[max(env(safe-area-inset-bottom),36px)] opacity-0 will-change-[opacity,transform] max-md:bg-gradient-to-t max-md:from-paper max-md:via-paper/85 max-md:to-transparent md:inset-y-0 md:flex md:items-center md:px-10 md:pt-0 md:pb-0 ${
                  c.align === "center"
                    ? "md:justify-center md:text-center"
                    : c.align === "right"
                      ? "md:justify-end md:bg-[linear-gradient(270deg,rgb(7_12_24/0.85),rgb(7_12_24/0.5)_34%,transparent_60%)]"
                      : "md:bg-[linear-gradient(90deg,rgb(7_12_24/0.85),rgb(7_12_24/0.5)_34%,transparent_60%)]"
                }`}
              >
                <ChapterText chapter={c} site={site} onFocusLink={c.cta ? showEnd : undefined} />
              </li>
            ))}
          </ol>

          <div
            ref={cue}
            className="pointer-events-none absolute bottom-9 left-10 hidden items-center gap-4 md:flex"
          >
            <span className="scroll-cue block h-10 w-px bg-gradient-to-b from-ink/60 to-ink/0" />
            <span className="caps text-muted">Scroll to descend</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChapterText({
  chapter: c,
  site,
  onFocusLink,
}: {
  chapter: Chapter;
  site: Site;
  onFocusLink?: () => void;
}) {
  const centered = c.align === "center";
  return (
    <div className={`w-full md:max-w-[min(560px,42vw)] ${centered ? "md:max-w-[760px]" : ""} ${c.id === "orbit" ? "md:-mt-[22vh]" : ""}`}>
      <h2 className="text-[38px] leading-[1.04] font-medium tracking-[-0.035em] text-balance md:text-[clamp(44px,5.4vw,80px)]">
        {c.title}
      </h2>
      <p className={`mt-4 text-[16px] leading-relaxed text-ink/75 md:mt-6 md:text-[18px] ${centered ? "md:mx-auto md:max-w-[560px]" : "md:max-w-[460px]"}`}>
        {c.body}
      </p>
      {c.figure === "ramp" && <RampLegend />}
      {c.figure === "capacity" && <CapacityBar site={site} />}
      {c.figure === "cohort" && <CohortLegend site={site} />}
      {c.cta && (
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4 md:mt-10 md:justify-center">
          <Link
            href="/check"
            onFocus={onFocusLink}
            className="rounded-full bg-ink px-7 py-3.5 text-[16px] font-semibold text-paper transition-colors hover:bg-sodium"
          >
            Check a project
          </Link>
          <Link
            href="/method"
            onFocus={onFocusLink}
            className="text-[16px] font-medium text-ink/80 underline decoration-ink/30 underline-offset-[6px] transition-colors hover:text-ink hover:decoration-ink"
          >
            How sure is this?
          </Link>
        </div>
      )}
    </div>
  );
}

function RampLegend() {
  return (
    <div className="mt-6 max-w-[320px] text-[13px] text-muted md:mt-8">
      <div className="flex gap-[2px]">
        {RAMP.map((c) => (
          <span key={c} className="h-2 flex-1 first:rounded-l-full last:rounded-r-full" style={{ background: c }} />
        ))}
      </div>
      <div className="mt-2 flex justify-between">
        <span>None withdrawn</span>
        <span>All withdrawn</span>
      </div>
    </div>
  );
}

function CapacityBar({ site }: { site: Site }) {
  const o = site.story.outcomes;
  const parts = [
    { key: "withdrawn", label: "withdrawn", gw: o.withdrawn.gw, cls: "bg-withdrawn" },
    { key: "waiting", label: "still waiting", gw: o.waiting.gw, cls: "bg-waiting" },
    { key: "operational", label: "running", gw: o.operational.gw, cls: "bg-operational" },
  ];
  const total = parts.reduce((a, p) => a + p.gw, 0);
  return (
    <figure className="mt-6 max-w-[460px] md:mt-8">
      <div className="flex h-3 gap-[2px]" role="img" aria-label="Capacity by outcome at the end of the data">
        {parts.map((p) => (
          <span
            key={p.key}
            className={`${p.cls} first:rounded-l-full last:rounded-r-full`}
            style={{ width: `${(100 * p.gw) / total}%` }}
          />
        ))}
      </div>
      <ul className="mt-4 grid grid-cols-3 gap-3 text-[14px]">
        {parts.map((p) => (
          <li key={p.key}>
            <span className={`mb-2 block h-[3px] w-5 rounded-full ${p.cls}`} />
            <span className="block text-[22px] leading-tight font-semibold tracking-[-0.02em] md:text-[26px]">
              {int(Math.round(p.gw))} GW
            </span>
            <span className="text-muted">{p.label}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function CohortLegend({ site }: { site: Site }) {
  const c = site.hero.counts;
  const parts = [
    { key: "withdrawn", n: c.withdrawn, label: "withdrew", cls: "bg-withdrawn" },
    { key: "waiting", n: c.waiting, label: "still waiting", cls: "bg-waiting" },
    { key: "operational", n: c.operational, label: "running", cls: "bg-operational" },
  ];
  return (
    <ul className="mt-6 grid max-w-[460px] grid-cols-3 gap-3 text-[14px] md:mt-8">
      {parts.map((p) => (
        <li key={p.key}>
          <span className={`mb-2 block h-2.5 w-2.5 rounded-full ${p.cls}`} />
          <span className="block text-[22px] leading-tight font-semibold tracking-[-0.02em] md:text-[26px]">{int(p.n)}</span>
          <span className="text-muted">{p.label}</span>
        </li>
      ))}
    </ul>
  );
}
