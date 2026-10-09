import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/format";

export type DealStage = "lead" | "qualified" | "proposal" | "won" | "lost";

/** One entry per stage: label, badge colours (text always present, never colour alone) and strip bar colour. */
export const STAGES: Record<DealStage, { label: string; badge: string; bar: string }> = {
  lead: { label: "Lead", badge: "bg-slate-100 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200", bar: "bg-slate-400" },
  qualified: { label: "Qualified", badge: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200", bar: "bg-sky-500" },
  proposal: { label: "Proposal", badge: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200", bar: "bg-violet-500" },
  won: { label: "Won", badge: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200", bar: "bg-emerald-500" },
  lost: { label: "Lost", badge: "bg-rose-100 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200", bar: "bg-rose-500" },
};
export const STAGE_ORDER = Object.keys(STAGES) as DealStage[];

export function StageBadge({ stage }: { stage: DealStage }) {
  return <Badge className={STAGES[stage].badge}>{STAGES[stage].label}</Badge>;
}

/** Proportional bar of deal value per stage, with a legend carrying the exact figures. */
export function PipelineStrip({ deals }: { deals: { stage: DealStage; valueCents: number }[] }) {
  const rows = STAGE_ORDER.map((s) => {
    const own = deals.filter((d) => d.stage === s);
    return { stage: s, count: own.length, cents: own.reduce((n, d) => n + d.valueCents, 0) };
  });
  const total = rows.reduce((n, r) => n + r.cents, 0);
  return (
    <div className="space-y-3">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label="Deal value by stage">
        {total > 0 &&
          rows.map((r) => r.cents > 0 && <div key={r.stage} className={STAGES[r.stage].bar} style={{ width: `${(r.cents / total) * 100}%` }} />)}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-5">
        {rows.map((r) => (
          <li key={r.stage} className="min-w-0">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className={`size-2 shrink-0 rounded-full ${STAGES[r.stage].bar}`} aria-hidden />
              {STAGES[r.stage].label} ({r.count})
            </span>
            <span className="block truncate font-semibold tabular-nums">{formatMoney(r.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
