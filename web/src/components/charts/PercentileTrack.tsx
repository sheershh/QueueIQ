import { evidenceText } from "@/lib/format";
import type { PercentileTarget } from "@/lib/types";

/** Where the model places this project among recent entrants, with how far to trust it. */
export default function PercentileTrack({
  label,
  evidenceLabel,
  t,
  years,
}: {
  label: string;
  evidenceLabel: string;
  t: PercentileTarget;
  years: [number, number];
}) {
  const p = Math.round(t.percentile);
  return (
    <div>
      <div className="text-[15px] text-muted">{label}</div>
      <div className="font-display text-[26px] leading-tight font-semibold">
        Higher than {p}% of {years[0]}–{years[1]} entrants
      </div>
      <div className="relative mt-4 mb-1 h-[6px] rounded-full bg-rule" role="img" aria-label={`${p}th percentile`}>
        {[25, 50, 75].map((x) => (
          <span key={x} className="absolute top-[-3px] h-[12px] w-px bg-paper" style={{ left: `${x}%` }} />
        ))}
        <span
          className="absolute top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-paper bg-ink transition-[left] duration-500 ease-out"
          style={{ left: `${p}%` }}
        />
      </div>
      <div className="flex justify-between text-[13px] text-muted">
        <span>Lowest</span>
        <span>Highest</span>
      </div>
      <p className="mt-2 text-[15px] leading-snug text-muted">
        {evidenceText(t.evidence, evidenceLabel)} The model has {t.evidence.label} here.
      </p>
    </div>
  );
}
