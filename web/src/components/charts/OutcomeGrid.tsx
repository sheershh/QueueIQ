import { GRID_LABELS, GRID_ORDER, gridCounts, shareText } from "@/lib/format";
import type { Comparable, GridKey } from "@/lib/types";

/** 100 squares, one per 1% of comparable past projects, in outcome colors. Squares keep their
 *  place when the answer changes, so a new answer recolors them in a short wave. */
export default function OutcomeGrid({ c }: { c: Pick<Comparable, GridKey> }) {
  const counts = gridCounts(c);
  const cells: GridKey[] = GRID_ORDER.flatMap((k) => Array<GridKey>(counts[k]).fill(k));
  const summary = GRID_ORDER.map((k) => `${counts[k]} ${GRID_LABELS[k].toLowerCase()}`).join(", ");
  return (
    <div>
      <div
        role="img"
        aria-label={`Out of 100 comparable projects: ${summary}`}
        className="grid max-w-[340px] grid-cols-10 gap-[3px]"
      >
        {cells.map((k, i) => (
          <i key={i} className={`cell cell-${k}`} style={{ ["--i" as string]: i }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
        {GRID_ORDER.map((k) => (
          <li key={k} className="flex items-center gap-2">
            <i className={`cell cell-${k} w-3`} />
            {GRID_LABELS[k]} {shareText(c[k])}
          </li>
        ))}
      </ul>
    </div>
  );
}
