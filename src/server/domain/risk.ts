// Pure. The single source of truth for overdue / at-risk rules (dashboard, project list, assistant, seed checks).
import { addDays } from "./dates";

type TaskLike = { status: string; dueDate: string | null; assigneeId: string | null };
type ProjectLike = { status: string; dueDate: string | null };

export const isTaskOverdue = (task: Pick<TaskLike, "status" | "dueDate">, today: string) =>
  !!task.dueDate && task.dueDate < today && task.status !== "done";

export function projectHealth(project: ProjectLike, tasks: TaskLike[], today: string) {
  const completed = project.status === "completed";
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "done").length;
  const open = tasks.filter((t) => t.status !== "done");
  const pctDone = total ? Math.round((done / total) * 100) : 0;
  const blocked = tasks.filter((t) => t.status === "blocked").length;
  const overdueTasks = tasks.filter((t) => isTaskOverdue(t, today)).length;

  const counts = new Map<string, number>();
  for (const t of open) if (t.assigneeId) counts.set(t.assigneeId, (counts.get(t.assigneeId) ?? 0) + 1);
  // most open tasks; ties broken by user id so the result is deterministic
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

  const due = project.dueDate;
  const overdue = !completed && !!due && due < today;
  const dueSoonLowProgress = !completed && !!due && due >= today && due <= addDays(today, 7) && pctDone < 50;
  const atRisk = !completed && (overdue || dueSoonLowProgress || blocked >= 1 || overdueTasks >= 3);
  const daysOverdue = overdue ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000) : 0;

  return {
    overdue,
    atRisk,
    daysOverdue,
    pctDone,
    blocked,
    overdueTasks,
    unassigned: open.filter((t) => !t.assigneeId).length,
    topAssignee: top ? { userId: top[0], openCount: top[1] } : null,
    noTasks: total === 0,
    dueSoonLowProgress,
  };
}
export type ProjectHealth = ReturnType<typeof projectHealth>;

export const severity = (h: ProjectHealth) =>
  h.daysOverdue * 2 + h.blocked * 5 + h.overdueTasks * 3 + h.unassigned + (h.dueSoonLowProgress ? 10 : 0);

/** Highest severity first, then name A-Z. */
export const rankBySeverity = <T extends { name: string; health: ProjectHealth }>(items: T[]) =>
  [...items].sort((a, b) => severity(b.health) - severity(a.health) || a.name.localeCompare(b.name));
