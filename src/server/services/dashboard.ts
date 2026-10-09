import type { Ctx } from "@/server/context";
import { customer, deal, project, task, team, PROJECT_STATUSES } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { dateIn, monthKey, todayIn } from "@/server/domain/dates";
import { revenueSummary, taskSummary, teamPerformance, topCustomers } from "@/server/domain/metrics";
import { projectHealth, rankBySeverity } from "@/server/domain/risk";
import { list as listActivity } from "./activity";

/** All dashboard widgets in one read (one query per table, all via tenant()). Any member may read (Q4). */
export function getDashboard(ctx: Ctx, now: Date = new Date()) {
  const t = tenant(ctx);
  // shortcut: loads every deal/customer/project/task row per visit and aggregates in JS; fine at SMB scale, move to SQL aggregates (plus a short cache) when a workspace reaches tens of thousands of rows.
  const today = todayIn(ctx.timezone, now);
  const deals = t.select({ customerId: deal.customerId, valueCents: deal.valueCents, stage: deal.stage, closeDate: deal.closeDate }, deal).all();
  const customers = t.select({ id: customer.id, name: customer.name, createdAt: customer.createdAt }, customer).all();
  const projects = t.select({ id: project.id, name: project.name, status: project.status, dueDate: project.dueDate, teamId: project.teamId }, project).all();
  const tasks = t.select({ projectId: task.projectId, status: task.status, dueDate: task.dueDate, assigneeId: task.assigneeId, completedAt: task.completedAt }, task).all();
  const teams = t.select({ id: team.id, name: team.name }, team).all().sort((a, b) => a.name.localeCompare(b.name));

  const byProject = Map.groupBy(tasks, (x) => x.projectId);
  const atRisk = rankBySeverity(
    projects.map((p) => ({ p, name: p.name, health: projectHealth(p, byProject.get(p.id) ?? [], today) })).filter((x) => x.health.atRisk),
  ).map(({ p, health: h }) => ({
    id: p.id, name: p.name, status: p.status, dueDate: p.dueDate,
    daysOverdue: h.daysOverdue, pctDone: h.pctDone, blocked: h.blocked, overdueTasks: h.overdueTasks,
  }));

  const month = monthKey(today);
  return {
    today,
    revenue: revenueSummary(deals, today),
    tasks: taskSummary(tasks, today, now),
    teams: teamPerformance(teams, projects, tasks, today, now, ctx.timezone),
    customers: {
      total: customers.length,
      newThisMonth: customers.filter((c) => monthKey(dateIn(ctx.timezone, c.createdAt.getTime())) === month).length,
      top: topCustomers(customers, deals),
    },
    projects: {
      total: projects.length,
      byStatus: PROJECT_STATUSES.map((status) => ({ status, count: projects.filter((p) => p.status === status).length })),
      atRisk,
    },
    activity: listActivity(ctx).items.slice(0, 10),
  };
}
export type Dashboard = ReturnType<typeof getDashboard>;
