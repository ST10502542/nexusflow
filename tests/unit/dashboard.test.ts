import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set() {}, get: () => undefined, getAll: () => [], delete() {} }),
}));

import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { activity, customer, deal, project, task, team } from "@/server/db/schema";
import { dateIn, todayIn } from "@/server/domain/dates";
import { taskSummary, teamPerformance, wonCents } from "@/server/domain/metrics";
import { seedDemo } from "@/server/seed/demo";
import { getDashboard } from "@/server/services/dashboard";
import { makeWorkspace } from "../helpers";

const TZ = "America/New_York";
const now = new Date("2026-10-09T15:00:00Z");
const today = "2026-10-09";
const d = (s: string) => new Date(`${s}T15:00:00Z`);
const t = (o: Partial<Parameters<typeof taskSummary>[0][number]> = {}) => ({ projectId: "p1", status: "todo", dueDate: null, completedAt: null, ...o });

describe("taskSummary / teamPerformance (pure)", () => {
  it("counts open, overdue, completed in last 7 days, and all 4 columns", () => {
    const s = taskSummary(
      [t({ dueDate: "2026-10-01" }), t({ status: "blocked" }), t({ status: "done", dueDate: "2026-10-01", completedAt: d("2026-10-03") }), t({ status: "done", completedAt: d("2026-10-01") })],
      today,
      now,
    );
    expect(s).toMatchObject({ open: 2, overdue: 1, completed7d: 1 });
    expect(s.byColumn).toEqual([{ status: "todo", count: 1 }, { status: "in_progress", count: 0 }, { status: "blocked", count: 1 }, { status: "done", count: 2 }]);
  });

  it("team on-time rate excludes undated tasks, and is null (not 0) with nothing qualifying", () => {
    const teams = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];
    const projects = [{ id: "p1", teamId: "a" }, { id: "p2", teamId: "b" }, { id: "p3", teamId: null }];
    const tasks = [
      t({ status: "done", dueDate: "2026-10-05", completedAt: d("2026-10-05") }), // on time
      t({ status: "done", dueDate: "2026-10-05", completedAt: d("2026-10-06") }), // late
      t({ status: "done", dueDate: null, completedAt: d("2026-10-06") }), // undated: counted done, not in rate
      t({ status: "done", dueDate: "2026-08-01", completedAt: d("2026-08-01") }), // outside 30d
      t({ dueDate: "2026-10-01" }), // overdue open
      t({ projectId: "p2", status: "done", dueDate: null, completedAt: d("2026-10-06") }),
      t({ projectId: "p3", dueDate: "2026-10-01" }),
    ];
    const r = teamPerformance(teams, projects, tasks, today, now, TZ);
    expect(r[0]).toMatchObject({ completed30d: 3, overdueOpen: 1, onTimePct: 50 });
    expect(r[1]).toMatchObject({ completed30d: 1, overdueOpen: 0, onTimePct: null });
    expect(r[2]).toMatchObject({ completed30d: 0, overdueOpen: 0, onTimePct: null });
  });
});

describe("getDashboard on the seeded demo (AC-S6-1..8)", () => {
  let ctx: Ctx;
  beforeAll(async () => {
    const { workspaceId } = await seedDemo({ name: "Dash Demo", slug: "dash-demo", emailDomain: "dash.test", timezone: TZ, now });
    ctx = { userId: "x", userName: "Owner", workspaceId, workspaceName: "Dash Demo", role: "member", timezone: TZ };
  }, 60_000);

  it("revenue equals the raw seeded deals", () => {
    const deals = db.select().from(deal).where(eq(deal.workspaceId, ctx.workspaceId)).all();
    const r = getDashboard(ctx, now).revenue;
    const sumMonth = (m: string) => deals.filter((x) => x.stage === "won" && x.closeDate?.startsWith(m)).reduce((n, x) => n + x.valueCents, 0);
    expect(r.thisMonthCents).toBe(sumMonth("2026-10"));
    expect(r.lastMonthCents).toBe(sumMonth("2026-09"));
    expect(r.thisMonthCents).toBeGreaterThan(0);
    expect(r.series).toHaveLength(12);
    expect(r.series.reduce((n, x) => n + x.cents, 0)).toBeLessThanOrEqual(wonCents(deals));
    expect(r.pipelineCents).toBe(deals.filter((x) => ["lead", "qualified", "proposal"].includes(x.stage)).reduce((n, x) => n + x.valueCents, 0));
  });

  it("tasks, teams, customers, projects and activity match raw rows", () => {
    const dash = getDashboard(ctx, now);
    const tasks = db.select().from(task).where(eq(task.workspaceId, ctx.workspaceId)).all();
    expect(dash.tasks.open).toBe(tasks.filter((x) => x.status !== "done").length);
    expect(dash.tasks.overdue).toBe(tasks.filter((x) => x.status !== "done" && x.dueDate && x.dueDate < today).length);
    expect(dash.tasks.completed7d).toBe(tasks.filter((x) => x.status === "done" && x.completedAt && x.completedAt.getTime() >= now.getTime() - 7 * 86_400_000).length);
    expect(dash.tasks.byColumn.reduce((n, c) => n + c.count, 0)).toBe(tasks.length);

    const teams = db.select().from(team).where(eq(team.workspaceId, ctx.workspaceId)).all();
    const projects = db.select().from(project).where(eq(project.workspaceId, ctx.workspaceId)).all();
    expect(dash.teams.map((x) => x.name)).toEqual(teams.map((x) => x.name).sort());
    for (const tm of dash.teams) {
      const ids = new Set(projects.filter((p) => p.teamId === tm.teamId).map((p) => p.id));
      const own = tasks.filter((x) => ids.has(x.projectId));
      expect(tm.overdueOpen).toBe(own.filter((x) => x.status !== "done" && x.dueDate && x.dueDate < today).length);
      const done = own.filter((x) => x.status === "done" && x.completedAt && x.completedAt.getTime() >= now.getTime() - 30 * 86_400_000);
      expect(tm.completed30d).toBe(done.length);
      const dated = done.filter((x) => x.dueDate);
      expect(tm.onTimePct).toBe(dated.length ? Math.round((dated.filter((x) => dateIn(TZ, x.completedAt!.getTime()) <= x.dueDate!).length / dated.length) * 100) : null);
    }

    const custs = db.select().from(customer).where(eq(customer.workspaceId, ctx.workspaceId)).all();
    expect(dash.customers.total).toBe(20);
    expect(dash.customers.newThisMonth).toBe(3);
    expect(dash.customers.top).toHaveLength(5);
    expect(dash.customers.top[0].wonCents).toBeGreaterThanOrEqual(dash.customers.top[4].wonCents);
    expect(custs.map((c) => c.id)).toContain(dash.customers.top[0].id);

    expect(dash.projects.total).toBe(8);
    expect(dash.projects.byStatus.reduce((n, c) => n + c.count, 0)).toBe(8);
    expect(dash.projects.atRisk.length).toBeGreaterThan(0);
    expect(dash.projects.atRisk.every((p) => p.status !== "completed")).toBe(true);

    expect(dash.activity).toHaveLength(10);
    const newest = db.select().from(activity).where(eq(activity.workspaceId, ctx.workspaceId)).all().map((a) => a.createdAt.getTime());
    expect(dash.activity[0].createdAt.getTime()).toBe(Math.max(...newest));
    expect(dash.today).toBe(todayIn(TZ, now));
  });

  it("AC-S6-8/S1-7: another workspace sees only its own (empty) numbers", () => {
    const other = makeWorkspace({ tz: TZ }).ctx;
    const dash = getDashboard(other, now);
    expect(dash.revenue.pipelineCents).toBe(0);
    expect(dash.revenue.changePct).toBeNull();
    expect(dash.tasks).toMatchObject({ open: 0, overdue: 0, completed7d: 0 });
    expect(dash.teams).toEqual([]);
    expect(dash.customers).toEqual({ total: 0, newThisMonth: 0, top: [] });
    expect(dash.projects).toMatchObject({ total: 0, atRisk: [] });
    expect(dash.activity).toEqual([]);
  });
});
