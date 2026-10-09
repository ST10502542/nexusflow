// Vetted, READ-ONLY, tenant-scoped reads. Reuses the dashboard's rules (risk.ts, metrics.ts) so answers match it exactly.
import { eq } from "drizzle-orm";
import { formatDate, formatMoney } from "@/lib/format";
import type { Ctx } from "@/server/context";
import { customer, deal, member, project, task, team, teamMember, user } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { addDays, todayIn, weekBounds } from "@/server/domain/dates";
import { revenueSummary, topCustomers, wonCentsInMonth } from "@/server/domain/metrics";
import { isTaskOverdue, projectHealth, rankBySeverity, type ProjectHealth } from "@/server/domain/risk";
import type { AssistantAnswer, Catalog, Intent, Named } from "./types";

export const MAX_ITEMS = 25;
const STATUS_LABEL: Record<string, string> = { planning: "Planning", active: "Active", on_hold: "On hold", completed: "Completed" };

export type AssistantData = ReturnType<typeof load>;

/** One select per table, all via tenant(ctx). Nothing here writes. */
export function load(ctx: Ctx, now: Date = new Date()) {
  const t = tenant(ctx);
  const people = t.select({ id: user.id, name: user.name }, member).innerJoin(user, eq(user.id, member.userId)).all();
  const teams = t.select({ id: team.id, name: team.name }, team).all();
  const memberships = t.select({ teamId: teamMember.teamId, userId: teamMember.userId }, teamMember).all();
  const projects = t
    .select({ id: project.id, name: project.name, status: project.status, dueDate: project.dueDate, teamId: project.teamId, leadId: project.leadId, customerId: project.customerId }, project)
    .all();
  const tasks = t
    .select({ id: task.id, projectId: task.projectId, title: task.title, status: task.status, dueDate: task.dueDate, assigneeId: task.assigneeId, completedAt: task.completedAt }, task)
    .all();
  const customers = t.select({ id: customer.id, name: customer.name }, customer).all();
  const deals = t.select({ customerId: deal.customerId, valueCents: deal.valueCents, stage: deal.stage, closeDate: deal.closeDate }, deal).all();
  return { today: todayIn(ctx.timezone, now), selfId: ctx.userId, people, teams, memberships, projects, tasks, customers, deals };
}

export const catalogOf = (d: AssistantData): Catalog => ({
  teams: d.teams,
  people: d.people,
  projects: d.projects.map(({ id, name }) => ({ id, name })),
  customers: d.customers,
  selfId: d.selfId,
});

export type RiskRow = { id: string; name: string; dueDate: string | null; health: ProjectHealth; topName: string | null };
export type RunResult = Pick<AssistantAnswer, "interpretation" | "filters" | "items" | "table" | "message"> & { empty?: string; risks?: RiskRow[] };

/** Chips as data (names may contain commas) plus the readable text form. */
const fx = (filters: string[]) => ({ filters, interpretation: `Filter: ${filters.join(", ")}` });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const dueMeta = (due: string | null, today: string) => {
  if (!due) return "no due date";
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000);
  return `due ${formatDate(due)}${days > 0 ? `, ${plural(days, "day")} overdue` : ""}`;
};

/** Pure over the loaded data. */
export function execute(intent: Intent, d: AssistantData): RunResult {
  const { today } = d;
  const name = new Map(d.people.map((p) => [p.id, p.name]));
  const projectName = new Map(d.projects.map((p) => [p.id, p.name]));
  const teamOfProject = new Map(d.projects.map((p) => [p.id, p.teamId]));
  const byProject = Map.groupBy(d.tasks, (x) => x.projectId);
  const kv = (k: string, v?: Named) => (v ? [`${k} = ${v.name}`] : []);
  const cap = <T,>(rows: T[]) => ({ rows: rows.slice(0, MAX_ITEMS), note: rows.length > MAX_ITEMS ? `Showing the first ${MAX_ITEMS} of ${rows.length}.` : undefined });
  const withName = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ");

  const projectRows = (f: { team?: Named; lead?: Named; customer?: Named; project?: Named }, keep: (h: ProjectHealth, p: (typeof d.projects)[number]) => boolean) =>
    rankBySeverity(
      d.projects
        .filter((p) => (!f.team || p.teamId === f.team.id) && (!f.lead || p.leadId === f.lead.id) && (!f.customer || p.customerId === f.customer.id) && (!f.project || p.id === f.project.id))
        .map((p) => ({ p, name: p.name, health: projectHealth(p, byProject.get(p.id) ?? [], today) }))
        .filter((x) => keep(x.health, x.p)),
    );
  const projectItem = ({ p, health: h }: { p: (typeof d.projects)[number]; health: ProjectHealth }) => ({
    id: p.id, title: p.name, href: `/projects/${p.id}`, meta: `${STATUS_LABEL[p.status] ?? p.status}, ${dueMeta(p.dueDate, today)}, ${h.pctDone}% done`,
  });
  const taskItem = (x: (typeof d.tasks)[number]) => ({
    id: x.id, title: x.title, href: `/tasks/${x.id}`,
    meta: `${projectName.get(x.projectId) ?? "Unknown project"}, ${x.assigneeId ? (name.get(x.assigneeId) ?? "Unknown") : "Unassigned"}, ${dueMeta(x.dueDate, today)}`,
  });
  const taskRows = (f: { team?: Named; assignee?: Named; project?: Named }, keep: (x: (typeof d.tasks)[number]) => boolean) =>
    d.tasks
      .filter((x) => (!f.team || teamOfProject.get(x.projectId) === f.team.id) && (!f.assignee || x.assigneeId === f.assignee.id) && (!f.project || x.projectId === f.project.id) && keep(x))
      .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.title.localeCompare(b.title));

  switch (intent.type) {
    case "projects": {
      const keep = intent.status === "overdue" ? (h: ProjectHealth) => h.overdue : intent.status === "at_risk" ? (h: ProjectHealth) => h.atRisk : (_h: ProjectHealth, p: { status: string }) => p.status !== "completed";
      const rows = projectRows(intent, keep);
      const word = { overdue: "overdue", at_risk: "at-risk", open: "open" }[intent.status];
      const { rows: shown, note } = cap(rows);
      return {
        ...fx(["projects", ...kv("team", intent.team), ...kv("lead", intent.lead), ...kv("customer", intent.customer), ...kv("project", intent.project), word]),
        empty: `${withName("No", word, intent.team?.name, "projects")}${intent.lead ? ` led by ${intent.lead.name}` : ""}${intent.customer ? ` for ${intent.customer.name}` : ""}.${intent.status === "open" ? "" : " Nice."}`,
        items: shown.map(projectItem),
        message: note,
        risks: intent.summarize ? shown.map(({ p, health }) => ({ id: p.id, name: p.name, dueDate: p.dueDate, health, topName: health.topAssignee ? (name.get(health.topAssignee.userId) ?? null) : null })) : undefined,
      };
    }
    case "tasks": {
      const rows = taskRows(intent, intent.status === "overdue" ? (x) => isTaskOverdue(x, today) : (x) => x.status !== "done");
      const { rows: shown, note } = cap(rows);
      return {
        ...fx(["tasks", ...kv("assignee", intent.assignee), ...kv("team", intent.team), ...kv("project", intent.project), intent.status]),
        empty: `${withName("No", intent.status, intent.team?.name, "tasks")}${intent.assignee ? ` for ${intent.assignee.name}` : ""}${intent.project ? ` in ${intent.project.name}` : ""}.${intent.status === "overdue" ? " Nice." : ""}`,
        items: shown.map(taskItem),
        message: note,
      };
    }
    case "due": {
      const w = intent.window;
      const [from, to] = w.kind === "this_week" ? Object.values(weekBounds(today)) : w.kind === "next_week" ? Object.values(weekBounds(addDays(today, 7))) : [today, addDays(today, w.n)];
      const label = w.kind === "days" ? `within ${w.n} days` : w.kind.replace("_", " ");
      const inRange = (due: string | null) => !!due && due >= from && due <= to;
      const filters = fx([intent.entity, ...kv("team", intent.team), ...kv(intent.entity === "projects" ? "lead" : "assignee", intent.person), `due ${label} (${from} to ${to})`]);
      const empty = `No ${intent.entity} due ${label}${intent.team ? ` for the ${intent.team.name} team` : ""}${intent.person ? ` for ${intent.person.name}` : ""}.`;
      if (intent.entity === "projects") {
        const { rows, note } = cap(projectRows({ team: intent.team, lead: intent.person }, (_h, p) => p.status !== "completed" && inRange(p.dueDate)).sort((a, b) => (a.p.dueDate ?? "").localeCompare(b.p.dueDate ?? "")));
        return { ...filters, empty, items: rows.map(projectItem), message: note };
      }
      const { rows, note } = cap(taskRows({ team: intent.team, assignee: intent.person }, (x) => x.status !== "done" && inRange(x.dueDate)));
      return { ...filters, empty, items: rows.map(taskItem), message: note };
    }
    case "workload": {
      const inTeam = intent.team ? new Set(d.memberships.filter((m) => m.teamId === intent.team!.id).map((m) => m.userId)) : null;
      const rows = d.people
        .filter((p) => !inTeam || inTeam.has(p.id))
        .map((p) => {
          const open = d.tasks.filter((x) => x.assigneeId === p.id && x.status !== "done");
          return { name: p.name, open: open.length, overdue: open.filter((x) => isTaskOverdue(x, today)).length };
        })
        .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
      return {
        ...fx(["workload", ...kv("team", intent.team)]),
        empty: `No people${intent.team ? ` in the ${intent.team.name} team` : ""} to show.`,
        table: rows.length ? { columns: ["Person", "Open tasks", "Overdue"], rows: rows.map((r) => [r.name, String(r.open), String(r.overdue)]) } : undefined,
      };
    }
    case "revenue": {
      const r = revenueSummary(d.deals, today);
      const year = today.slice(0, 4);
      const cents =
        intent.period === "this_month" ? r.thisMonthCents
        : intent.period === "last_month" ? r.lastMonthCents
        : Array.from({ length: 12 }, (_, i) => wonCentsInMonth(d.deals, `${year}-${String(i + 1).padStart(2, "0")}`)).reduce((a, b) => a + b, 0);
      const label = intent.period.replace("_", " ");
      return { ...fx(["revenue", label, "Won deals"]), table: { columns: ["Period", "Won revenue"], rows: [[label[0].toUpperCase() + label.slice(1), formatMoney(cents)]] } };
    }
    case "top_customers": {
      const rows = topCustomers(d.customers, d.deals, intent.n);
      return {
        ...fx(["customers", `top ${intent.n} by Won revenue`]),
        empty: "No Won deals yet, so there are no top customers to show.",
        table: rows.length ? { columns: ["Customer", "Won revenue"], rows: rows.map((c) => [c.name, formatMoney(c.wonCents)]) } : undefined,
      };
    }
  }
}
