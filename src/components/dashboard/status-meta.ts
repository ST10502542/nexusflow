// Kept out of the "use client" charts module so server components can read it.
export const STATUS_META = {
  planning: { label: "Planning", color: "var(--chart-2)", dot: "bg-chart-2" },
  active: { label: "Active", color: "var(--chart-1)", dot: "bg-chart-1" },
  on_hold: { label: "On hold", color: "var(--chart-4)", dot: "bg-chart-4" },
  completed: { label: "Completed", color: "var(--chart-3)", dot: "bg-chart-3" },
} as const;
