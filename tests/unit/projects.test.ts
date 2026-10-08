import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, customer, project, task } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { list as listActivity } from "@/server/services/activity";
import { createProject, deleteProject, getProject, listProjects, updateProject } from "@/server/services/projects";
import { createTeam } from "@/server/services/teams";
import { addMember, makeWorkspace } from "../helpers";

const NOW = new Date("2026-06-15T12:00:00Z"); // today = 2026-06-15 in UTC
const code = (c: string) => expect.objectContaining({ code: c });
const addTask = (ctx: ReturnType<typeof makeWorkspace>["ctx"], projectId: string, over: Partial<typeof task.$inferInsert> = {}) =>
  tenant(ctx).insert(task, { projectId, title: "t", position: 0, createdById: ctx.userId, ...over });
const actions = (ws: { workspaceId: string }) =>
  db.select().from(activity).where(eq(activity.workspaceId, ws.workspaceId)).all().map((a) => a.action);

describe("createProject", () => {
  it("applies defaults and logs project.created (AC-S3-1)", () => {
    const { ctx } = makeWorkspace();
    const { id } = createProject(ctx, { name: "  Alpha  " });
    expect(db.select().from(project).where(eq(project.id, id)).get()).toMatchObject({
      name: "Alpha",
      status: "planning",
      teamId: null,
      leadId: null,
      dueDate: null,
      createdById: ctx.userId,
      workspaceId: ctx.workspaceId,
    });
    expect(listActivity(ctx).items[0]).toMatchObject({ action: "project.created", itemType: "project", itemName: "Alpha", projectId: id });
  });

  it("stores team, lead, customer and dates; blank strings and null mean unset", () => {
    const ws = makeWorkspace();
    const lead = addMember(ws, "member");
    const { id: teamId } = createTeam(ws.ctx, { name: "Dev" });
    const c = tenant(ws.ctx).insert(customer, { name: "Initech" });
    const { id } = createProject(ws.ctx, {
      name: "P",
      teamId,
      leadId: lead.ctx.userId,
      customerId: c.id,
      startDate: "2026-06-01",
      dueDate: "2026-06-30",
      status: "active",
    });
    expect(getProject(ws.ctx, id, NOW)).toMatchObject({
      team: { id: teamId, name: "Dev" },
      lead: { id: lead.ctx.userId, name: lead.ctx.userName },
      customer: { id: c.id, name: "Initech" },
      status: "active",
    });
    const { id: id2 } = createProject(ws.ctx, { name: "Q", teamId: "", leadId: null, dueDate: "" });
    expect(getProject(ws.ctx, id2, NOW)).toMatchObject({ team: null, lead: null, dueDate: null });
  });

  it("rejects an empty name, a due date before the start date and bad dates (field errors)", () => {
    const { ctx } = makeWorkspace();
    expect(() => createProject(ctx, { name: "  " })).toThrowError(code("VALIDATION"));
    try {
      createProject(ctx, { name: "P", startDate: "2026-06-10", dueDate: "2026-06-09" });
      expect.unreachable();
    } catch (e) {
      expect((e as { fieldErrors: unknown }).fieldErrors).toEqual({ dueDate: ["Due date can't be before the start date"] });
    }
    expect(() => createProject(ctx, { name: "P", dueDate: "2026-13-45" })).toThrowError(code("VALIDATION"));
    expect(createProject(ctx, { name: "Same day", startDate: "2026-06-10", dueDate: "2026-06-10" }).id).toBeTruthy();
    expect(db.select().from(project).where(eq(project.workspaceId, ctx.workspaceId)).all()).toHaveLength(1);
  });

  it("rejects a lead who is not a workspace member", () => {
    const ws = makeWorkspace();
    const outsider = makeWorkspace();
    expect(() => createProject(ws.ctx, { name: "P", leadId: outsider.ctx.userId })).toThrowError(
      expect.objectContaining({ code: "VALIDATION", fieldErrors: { leadId: ["Must be a workspace member"] } }),
    );
  });

  it("cross-tenant teamId or customerId gives NOT_FOUND and creates nothing", () => {
    const a = makeWorkspace();
    const b = makeWorkspace();
    const { id: bTeam } = createTeam(b.ctx, { name: "Globex Team" });
    const bCustomer = tenant(b.ctx).insert(customer, { name: "Globex Client" });
    expect(() => createProject(a.ctx, { name: "P", teamId: bTeam })).toThrowError(code("NOT_FOUND"));
    expect(() => createProject(a.ctx, { name: "P", customerId: bCustomer.id })).toThrowError(code("NOT_FOUND"));
    expect(listProjects(a.ctx)).toEqual([]);
    expect(actions(a.ctx)).toEqual([]);
  });
});

describe("updateProject", () => {
  it("logs project.updated for field edits and project.status_changed (with from/to) for status", () => {
    const { ctx } = makeWorkspace();
    const { id } = createProject(ctx, { name: "P" });
    updateProject(ctx, { projectId: id, name: "P2", description: "d" });
    updateProject(ctx, { projectId: id, name: "P2", description: "d", status: "active" });
    const rows = db.select().from(activity).where(eq(activity.workspaceId, ctx.workspaceId)).all();
    const by = (a: string) => rows.filter((r) => r.action === a);
    expect(by("project.updated")).toHaveLength(1);
    expect(by("project.updated")[0].itemName).toBe("P2");
    expect(by("project.status_changed")).toHaveLength(1);
    expect(JSON.parse(by("project.status_changed")[0].meta!)).toEqual({ from: "planning", to: "active" });
    expect(getProject(ctx, id, NOW)).toMatchObject({ name: "P2", description: "d", status: "active" });
  });

  it("a save with no changes logs nothing; an absent status keeps the current one", () => {
    const { ctx } = makeWorkspace();
    const { id } = createProject(ctx, { name: "P", status: "on_hold" });
    updateProject(ctx, { projectId: id, name: "P" });
    expect(actions(ctx)).toEqual(["project.created"]);
    expect(getProject(ctx, id, NOW).status).toBe("on_hold");
  });

  it("validates dates and references like create, and an unknown id is NOT_FOUND", () => {
    const ws = makeWorkspace();
    const b = makeWorkspace();
    const { id } = createProject(ws.ctx, { name: "P" });
    expect(() => updateProject(ws.ctx, { projectId: id, name: "P", startDate: "2026-06-02", dueDate: "2026-06-01" })).toThrowError(code("VALIDATION"));
    expect(() => updateProject(ws.ctx, { projectId: id, name: "P", leadId: b.ctx.userId })).toThrowError(code("VALIDATION"));
    expect(() => updateProject(ws.ctx, { projectId: "nope", name: "P" })).toThrowError(code("NOT_FOUND"));
  });
});

describe("listProjects / getProject (AC-S3-3, AC-S3-6)", () => {
  it("reports progress and the overdue / at-risk badge, completed is never badged", () => {
    const { ctx } = makeWorkspace();
    const overdue = createProject(ctx, { name: "Late", status: "active", dueDate: "2026-06-10" }).id;
    const risky = createProject(ctx, { name: "Blocked", status: "active", dueDate: "2026-09-01" }).id;
    const fine = createProject(ctx, { name: "Fine", status: "active", dueDate: "2026-09-01" }).id;
    const completed = createProject(ctx, { name: "Done late", status: "completed", dueDate: "2026-01-01" }).id;
    addTask(ctx, overdue, { status: "done" });
    addTask(ctx, overdue);
    addTask(ctx, risky, { status: "blocked" });
    addTask(ctx, completed, { status: "blocked" });
    const byId = Object.fromEntries(listProjects(ctx, {}, NOW).map((p) => [p.id, p]));
    expect(byId[overdue]).toMatchObject({ badge: "overdue", pctDone: 50, taskCount: 2, daysOverdue: 5 });
    expect(byId[risky]).toMatchObject({ badge: "at_risk", pctDone: 0 });
    expect(byId[fine]).toMatchObject({ badge: null, pctDone: 0, taskCount: 0 });
    expect(byId[completed]).toMatchObject({ badge: null });
    expect(getProject(ctx, overdue, NOW).badge).toBe("overdue");
  });

  it("uses the workspace timezone for today", () => {
    const { ctx } = makeWorkspace({ tz: "America/New_York" });
    const { id } = createProject(ctx, { name: "P", status: "active", dueDate: "2026-06-15" });
    const t = (iso: string) => getProject(ctx, id, new Date(iso)).badge;
    expect(t("2026-06-16T03:59:00Z")).toBe("at_risk"); // still the 15th in New York: due today, not overdue
    expect(t("2026-06-16T04:01:00Z")).toBe("overdue");
  });

  it("filters by status and team", () => {
    const ws = makeWorkspace();
    const { id: dev } = createTeam(ws.ctx, { name: "Dev" });
    const { id: design } = createTeam(ws.ctx, { name: "Design" });
    createProject(ws.ctx, { name: "A", teamId: dev, status: "active" });
    createProject(ws.ctx, { name: "B", teamId: design, status: "active" });
    createProject(ws.ctx, { name: "C", teamId: dev, status: "planning" });
    const names = (f: Parameters<typeof listProjects>[1]) => listProjects(ws.ctx, f, NOW).map((p) => p.name);
    expect(names({})).toEqual(["A", "B", "C"]);
    expect(names({ status: "active" })).toEqual(["A", "B"]);
    expect(names({ teamId: dev })).toEqual(["A", "C"]);
    expect(names({ teamId: dev, status: "active" })).toEqual(["A"]);
  });

  it("getProject of another workspace's id is NOT_FOUND", () => {
    const a = makeWorkspace();
    const { id } = createProject(makeWorkspace().ctx, { name: "Secret" });
    expect(() => getProject(a.ctx, id)).toThrowError(code("NOT_FOUND"));
  });
});

describe("deleteProject (AC-S3-4)", () => {
  it("cascades tasks, keeps activity with the project name, and logs project.deleted", () => {
    const ws = makeWorkspace();
    const { id } = createProject(ws.ctx, { name: "Doomed" });
    const other = createProject(ws.ctx, { name: "Keep" }).id;
    addTask(ws.ctx, id);
    addTask(ws.ctx, id);
    addTask(ws.ctx, other);
    deleteProject(ws.ctx, { projectId: id });
    expect(db.select().from(project).where(eq(project.id, id)).get()).toBeUndefined();
    expect(db.select().from(task).all().filter((t) => t.projectId === id)).toHaveLength(0);
    expect(db.select().from(task).where(eq(task.workspaceId, ws.ctx.workspaceId)).all()).toHaveLength(1);
    const log = listActivity(ws.ctx, { projectId: id }).items;
    expect(log.map((l) => l.action).sort()).toEqual(["project.created", "project.deleted"]);
    expect(log.every((l) => l.itemName === "Doomed")).toBe(true);
  });

  it("unknown or foreign id gives NOT_FOUND", () => {
    const a = makeWorkspace();
    const { id } = createProject(makeWorkspace().ctx, { name: "Theirs" });
    expect(() => deleteProject(a.ctx, { projectId: id })).toThrowError(code("NOT_FOUND"));
  });
});
