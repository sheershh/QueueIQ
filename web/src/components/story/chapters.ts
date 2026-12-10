// The home page's story, one chapter per camera stop. Every number comes from site.json, which
// scripts/site_data.py computes from the data; nothing here is typed by hand.
import { int } from "@/lib/format";
import type { Site } from "@/lib/types";

export type Align = "center" | "left" | "right";

export interface Chapter {
  id: string;
  /** Scroll progress (0 to 1) at which the camera arrives and this text is fully shown. */
  stop: number;
  /** Progress shown for this chapter when motion is reduced (the scene's finished state). */
  still: number;
  align: Align;
  title: string;
  body: string;
  figure?: "ramp" | "capacity" | "cohort";
  cta?: boolean;
}

/** Camera stops, shared with the 3D scene. */
export const STOPS = [0, 0.2, 0.4, 0.6, 0.8, 1] as const;

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const numberWord = (n: number) => WORDS[n] ?? String(n);
const capitalise = (w: string) => w[0].toUpperCase() + w.slice(1);

function isoList(isos: string[]): string {
  return isos.length > 1 ? `${isos.slice(0, -1).join(", ")} and ${isos.at(-1)}` : isos[0];
}

export function chapters(site: Site): Chapter[] {
  const s = site.story;
  const o = s.outcomes;
  const h = site.hero;
  const asOf = s.as_of.slice(0, 4);
  const running = Math.round((100 * o.operational.n) / s.n);
  const sig = site.signal;
  return [
    {
      id: "orbit",
      stop: STOPS[0],
      still: STOPS[0],
      align: "center",
      title: "The line to plug in",
      body:
        `Since ${s.years[0]}, ${int(s.n)} power projects have asked to connect to four US grids: ` +
        `${isoList(s.isos)}. By the end of ${asOf}, ${running}% of them were running.`,
    },
    {
      id: "lights",
      stop: STOPS[1],
      still: STOPS[1],
      align: "left",
      title: "Every light is a county’s queue",
      body:
        `Across the ${Object.keys(site.options.state_isos).length} states these grids reach, ` +
        `${int(s.counties_with_requests)} counties received requests in the five years before ` +
        `${Number(asOf) + 1}. The taller the light, the more requests; the redder, the more of them ` +
        "have already withdrawn.",
      figure: "ramp",
    },
    {
      id: "capacity",
      stop: STOPS[2],
      still: STOPS[2],
      align: "right",
      title: `${int(Math.round(s.gw))} gigawatts asked to connect`,
      body: `That is every request in the four grids since ${s.years[0]}. Where it stood at the end of ${asOf}:`,
      figure: "capacity",
    },
    {
      id: "cohort",
      stop: STOPS[3],
      still: 0.64,
      align: "left",
      title: `${capitalise(numberWord(h.horizon_months / 12))} years in, ${
        h.counts.withdrawn > h.n / 2 ? "most had given up" : "many had given up"
      }`,
      body:
        `Each dot is one of the ${int(h.n)} projects that entered in ${h.years[0]}–${h.years[1]}. ` +
        `Where they stood ${h.horizon_months / 12} years after entering:`,
      figure: "cohort",
    },
    {
      id: "model",
      stop: STOPS[4],
      still: STOPS[4],
      align: "right",
      title: "A model that knows its limits",
      body:
        `Given one project that reached operation and one that didn’t, the model ranks them the ` +
        `right way round ${Math.round(100 * sig.operational.auc)}% of the time. For withdrawal it ` +
        `manages ${Math.round(100 * sig.withdrawn.auc)}%` +
        (sig.withdrawn.auc < 0.6 ? ", only a little better than the 50% of a coin flip. " : ". ") +
        "So QueueIQ leads with what really happened to projects like yours.",
    },
    {
      id: "check",
      stop: STOPS[5],
      still: STOPS[5],
      align: "center",
      title: "Check a project before it joins the line",
      body: "Pick a county, describe the project, and see what happened to the ones like it.",
      cta: true,
    },
  ];
}
