import { CalendarIcon, ChevronDownIcon, ChevronUpIcon, ChevronsUpIcon, ClockAlertIcon, EqualIcon } from "lucide-react";
import { formatDate } from "@/lib/format";
import { cn } from "cn";

export const STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export type TaskStatus = (typeof STATUSES)[number];
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof PRIORITIES)[number];

export const STATUS_META: Record<TaskStatus, { label: string; dot: string }> = {
  todo: { label: "To Do", dot: "bg-slate-400" },
  in_progress: { label: "In Progress", dot: "bg-primary" },
  blocked: { label: "Blocked", dot: "bg-rose-500" },
  done: { label: "Done", dot: "bg-emerald-500" },
};

export const PRIORITY_META: Record<TaskPriority, { label: string; icon: typeof EqualIcon; tone: string }> = {
  low: { label: "Low", icon: ChevronDownIcon, tone: "text-muted-foreground" },
  medium: { label: "Medium", icon: EqualIcon, tone: "text-sky-600 dark:text-sky-400" },
  high: { label: "High", icon: ChevronUpIcon, tone: "text-orange-600 dark:text-orange-400" },
  urgent: { label: "Urgent", icon: ChevronsUpIcon, tone: "text-rose-600 dark:text-rose-400" },
};

/** Icon plus text so priority never relies on colour alone. */
export function PriorityMarker({ priority, labelled = true }: { priority: TaskPriority; labelled?: boolean }) {
  const { label, icon: Icon, tone } = PRIORITY_META[priority];
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", tone)} title={`${label} priority`}>
      <Icon className="size-3.5" aria-hidden />
      {labelled ? label : <span className="sr-only">{label} priority</span>}
    </span>
  );
}

export function DueChip({ dueDate, overdue }: { dueDate: string | null; overdue: boolean }) {
  if (!dueDate) return null;
  const Icon = overdue ? ClockAlertIcon : CalendarIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums",
        overdue ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {overdue && <span>Overdue</span>}
      <span className={overdue ? "opacity-80" : undefined}>{overdue ? `· ${formatDate(dueDate)}` : formatDate(dueDate)}</span>
    </span>
  );
}
