import { AlertTriangleIcon, ClockAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export const STATUS_LABEL = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_LABEL }) {
  return <Badge variant={status === "completed" ? "default" : "secondary"}>{STATUS_LABEL[status]}</Badge>;
}

/** Overdue / At risk indicator; text plus icon so it never relies on colour alone. */
export function HealthBadge({ badge, daysOverdue }: { badge: "overdue" | "at_risk" | null; daysOverdue: number }) {
  if (badge === "overdue") {
    return (
      <Badge variant="destructive">
        <ClockAlertIcon /> Overdue{daysOverdue > 0 ? ` ${daysOverdue}d` : ""}
      </Badge>
    );
  }
  if (badge === "at_risk") {
    return (
      <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
        <AlertTriangleIcon /> At risk
      </Badge>
    );
  }
  return null;
}
