import { formatDate } from "@/lib/format";
import type { RiskRow } from "./run";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Ranked (caller passes rows already ordered by severity). `1. Mobile App v2: 12 days overdue, 40% done, 2 blocked tasks, ... Most loaded: Maya Chen (6 open tasks).` */
export function summarize(rows: RiskRow[]): string[] {
  return rows.map((r, i) => {
    const h = r.health;
    const parts = [
      h.overdue ? `${plural(h.daysOverdue, "day")} overdue` : h.dueSoonLowProgress ? `due ${formatDate(r.dueDate!)}` : "",
      `${h.pctDone}% done`,
      h.blocked ? plural(h.blocked, "blocked task") : "",
      h.overdueTasks ? plural(h.overdueTasks, "overdue task") : "",
      h.unassigned ? plural(h.unassigned, "unassigned task") : "",
      h.noTasks ? "no tasks yet" : "",
    ].filter(Boolean);
    const top = h.topAssignee && r.topName ? ` Most loaded: ${r.topName} (${plural(h.topAssignee.openCount, "open task")}).` : "";
    return `${i + 1}. ${r.name}: ${parts.join(", ")}.${top}`;
  });
}
