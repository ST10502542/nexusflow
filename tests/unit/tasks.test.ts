import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, notification, project, task } from "@/server/db/schema";
import { listEmployees, removeMember } from "@/server/services/members";
import { createProject, listProjects } from "@/server/services/projects";
import { createTask, deleteTask, getBoard, getTask, moveTask, myTasks, updateTask } from "@/server/services/tasks";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

const NOW = new Date("2026-06-15T12:00:00Z"); // today = 2026-06-15 UTC
const code = (c: string) => expect.objectContaining({ code: c });
const row = (id: string) => db.select().from(task).where(eq(task.id, id)).get()!;
const acts = (ctx: { workspaceId: string }, action: string) =>
  db.select().from(activity).where(and(eq(activity.workspaceId, ctx.workspaceId), eq(activity.action, action))).all();
const notes = (ctx: { workspaceId: string }) => db.select().from(notification).where(eq(notification.workspaceId, ctx.workspaceId)).all();
const setup = () => {
  const ws = makeWorkspace();
  return { ws, pid: createProject(ws.ctx, { name: "P" }).id };
};
const ids = (ctx: ReturnType<typeof makeWorkspace>["ctx"], pid: string, s: "todo" | "in_progress" | "blocked" | "done") =>
  getBoard(ctx, pid, NOW).columns[s].map((c) => c.title);

describe("createTask (AC-S4-2)", () => {
  it("lands at the bottom of To Do with defaults and logs task.created", () => {
    const { ws, pid } = setup();
    createTask(ws.ctx, { projectId: pid, title: "  A " });
    const { id } = createTask(ws.ctx, { projectId: pid, title: "B", dueDate: "2026-06-20", priority: "high" });
    expect(row(id)).toMatchObject({ status: "todo", position: 1, priority: "high", dueDate: "2026-06-20", version: 1, createdById: ws.ctx.userId });
    expect(ids(ws.ctx, pid, "todo")).toEqual(["A", "B"]);
    expect(acts(ws.ctx, "task.created").map((a) => a.action)).toContain("task.created");
    expect(createTask(ws.ctx, { projectId: pid, title: "C" })).toBeTruthy();
    expect(getBoard(ws.ctx, pid).columns.todo[2].version).toBe(1);
  });

  it("validates title, assignee membership and project", () => {
    const { ws, pid } = setup();
    const other = makeWorkspace();
    expect(() => createTask(ws.ctx, { projectId: pid, title: " " })).toThrowError(code("VALIDATION"));
    expect(() => createTask(ws.ctx, { projectId: pid, title: "x", assigneeId: other.ctx.userId })).toThrowError(code("VALIDATION"));
    expect(() => createTask(ws.ctx, { projectId: "nope", title: "x" })).toThrowError(code("NOT_FOUND"));
  });

  it("assignment notifies the assignee, never yourself (AC-S11-1a)", () => {
    const { ws, pid } = setup();
    const m = addMember(ws, "member");
    createTask(ws.ctx, { projectId: pid, title: "mine", assigneeId: ws.ctx.userId });
    expect(notes(ws.ctx)).toHaveLength(0);
    const { id } = createTask(ws.ctx, { projectId: pid, title: "yours", assigneeId: m.ctx.userId });
    expect(notes(ws.ctx)).toMatchObject([
      { recipientId: m.ctx.userId, type: "task_assigned", href: `/tasks/${id}` },
    ]);
  });
});

describe("moveTask (AC-S4-3)", () => {
  it("moves across columns, rewrites positions 0..n-1, sets and clears completedAt", () => {
    const { ws, pid } = setup();
    const [a, b, c] = ["A", "B", "C"].map((title) => createTask(ws.ctx, { projectId: pid, title }).id);
    moveTask(ws.ctx, { taskId: b, toStatus: "done", toIndex: 0 }, NOW);
    expect(row(b)).toMatchObject({ status: "done", position: 0, version: 2, completedAt: NOW });
    expect([row(a).position, row(c).position]).toEqual([0, 1]);
    moveTask(ws.ctx, { taskId: a, toStatus: "done", toIndex: 99 }, NOW);
    expect(ids(ws.ctx, pid, "done")).toEqual(["B", "A"]);
    expect(row(c).position).toBe(0);
    moveTask(ws.ctx, { taskId: b, toStatus: "todo", toIndex: 0 }, NOW);
    expect(row(b)).toMatchObject({ status: "todo", position: 0, completedAt: null });
    expect(ids(ws.ctx, pid, "todo")).toEqual(["B", "C"]);
    expect(acts(ws.ctx, "task.moved")).toHaveLength(3);
  });

  it("reorders within a column without logging", () => {
    const { ws, pid } = setup();
    const [a, , c] = ["A", "B", "C"].map((title) => createTask(ws.ctx, { projectId: pid, title }).id);
    moveTask(ws.ctx, { taskId: c, toStatus: "todo", toIndex: 0 });
    expect(ids(ws.ctx, pid, "todo")).toEqual(["C", "A", "B"]);
    expect(row(a).position).toBe(1);
    expect(acts(ws.ctx, "task.moved")).toHaveLength(0);
  });
});

describe("updateTask (AC-S4-7)", () => {
  it("rejects a stale version and keeps the first save", () => {
    const { ws, pid } = setup();
    const { id } = createTask(ws.ctx, { projectId: pid, title: "T" });
    expect(updateTask(ws.ctx, { taskId: id, version: 1, title: "first" })).toEqual({ version: 2 });
    expect(() => updateTask(ws.ctx, { taskId: id, version: 1, title: "second" })).toThrowError(
      expect.objectContaining({ code: "CONFLICT", message: "This task was changed by someone else, refresh to see the latest" }),
    );
    expect(row(id).title).toBe("first");
    expect(() => updateTask(ws.ctx, { taskId: "nope", version: 1 })).toThrowError(code("NOT_FOUND"));
  });

  it("clears optional fields, follows the completedAt rule and notifies on reassignment", () => {
    const { ws, pid } = setup();
    const m = addMember(ws, "member");
    const { id } = createTask(ws.ctx, { projectId: pid, title: "T", dueDate: "2026-06-20", description: "d" });
    updateTask(ws.ctx, { taskId: id, version: 1, assigneeId: m.ctx.userId, status: "done", dueDate: null, description: "" }, NOW);
    expect(row(id)).toMatchObject({ assigneeId: m.ctx.userId, status: "done", dueDate: null, description: null, completedAt: NOW });
    expect(notes(ws.ctx)).toHaveLength(1);
    updateTask(ws.ctx, { taskId: id, version: 2, status: "todo", assigneeId: m.ctx.userId }, NOW);
    expect(row(id)).toMatchObject({ status: "todo", completedAt: null });
    expect(notes(ws.ctx)).toHaveLength(1); // same assignee: no repeat
    expect(() => updateTask(ws.ctx, { taskId: id, version: 3, assigneeId: makeWorkspace().ctx.userId })).toThrowError(code("VALIDATION"));
  });
});

describe("deleteTask (AC-S4-6)", () => {
  it("creator and manager may delete; another member may not", () => {
    const { ws, pid } = setup();
    const creator = addMember(ws, "member");
    const other = addMember(ws, "member");
    const manager = addMember(ws, "manager");
    const mk = () => createTask(creator.ctx, { projectId: pid, title: "T" }).id;
    const t1 = mk();
    expect(() => deleteTask(other.ctx, { taskId: t1 })).toThrowError(code("FORBIDDEN"));
    expect(row(t1)).toBeTruthy();
    deleteTask(creator.ctx, { taskId: t1 });
    deleteTask(manager.ctx, { taskId: mk() });
    deleteTask(ws.ctx, { taskId: mk() });
    expect(db.select().from(task).where(eq(task.workspaceId, ws.ctx.workspaceId)).all()).toHaveLength(0);
    expect(acts(ws.ctx, "task.deleted")).toHaveLength(3);
  });
});

describe("reads", () => {
  it("getBoard: columns, overdue marker (never for done), assignee, members", () => {
    const { ws, pid } = setup();
    const m = addMember(ws, "member");
    const late = createTask(ws.ctx, { projectId: pid, title: "late", dueDate: "2026-06-14", assigneeId: m.ctx.userId }).id;
    const done = createTask(ws.ctx, { projectId: pid, title: "done", dueDate: "2026-06-14" }).id;
    moveTask(ws.ctx, { taskId: done, toStatus: "done", toIndex: 0 });
    const b = getBoard(ws.ctx, pid, NOW);
    expect(b.columns.todo[0]).toMatchObject({ id: late, overdue: true, assignee: { id: m.ctx.userId, name: m.ctx.userName }, commentCount: 0, attachmentCount: 0 });
    expect(b.columns.done[0].overdue).toBe(false);
    expect(Object.keys(b.columns)).toEqual(["todo", "in_progress", "blocked", "done"]);
    expect(b.members.map((x) => x.userId).sort()).toEqual([ws.ctx.userId, m.ctx.userId].sort());
    expect(b.project.id).toBe(pid);
    expect(getTask(m.ctx, late, NOW)).toMatchObject({ title: "late", projectName: "P", overdue: true, canDelete: false });
    expect(getTask(ws.ctx, late, NOW).canDelete).toBe(true);
  });

  it("myTasks: only my open tasks, overdue first, then due date asc, no date last (AC-S4-9)", () => {
    const { ws, pid } = setup();
    const me = ws.ctx.userId;
    const mk = (title: string, dueDate?: string) => createTask(ws.ctx, { projectId: pid, title, dueDate, assigneeId: me }).id;
    mk("nodate");
    mk("future", "2026-06-30");
    mk("soon", "2026-06-16");
    mk("old", "2026-06-01");
    mk("today", "2026-06-15");
    moveTask(ws.ctx, { taskId: mk("finished", "2026-06-01"), toStatus: "done", toIndex: 0 });
    createTask(ws.ctx, { projectId: pid, title: "notmine", dueDate: "2026-06-01" });
    const list = myTasks(ws.ctx, NOW);
    expect(list.map((x) => x.title)).toEqual(["old", "today", "soon", "future", "nodate"]);
    expect(list.map((x) => x.overdue)).toEqual([true, false, false, false, false]);
    expect(list[0].projectName).toBe("P");
  });
});

describe("open task count and project progress", () => {
  it("listEmployees counts only open assigned tasks; removal drops the count", () => {
    const { ws, pid } = setup();
    const m = addMember(ws, "member");
    const mk = () => createTask(ws.ctx, { projectId: pid, title: "t", assigneeId: m.ctx.userId }).id;
    mk();
    mk();
    moveTask(ws.ctx, { taskId: mk(), toStatus: "done", toIndex: 0 });
    const count = (uid: string) => listEmployees(ws.ctx).find((e) => e.userId === uid)!.openTaskCount;
    expect(count(m.ctx.userId)).toBe(2);
    expect(count(ws.ctx.userId)).toBe(0);
    removeMember(ws.ctx, { memberId: memberIdOf(m.ctx.userId) });
    expect(listEmployees(ws.ctx).map((e) => e.userId)).not.toContain(m.ctx.userId);
  });

  it("listProjects groups tasks per project", () => {
    const ws = makeWorkspace();
    const a = createProject(ws.ctx, { name: "A" }).id;
    const b = createProject(ws.ctx, { name: "B" }).id;
    createTask(ws.ctx, { projectId: a, title: "1" });
    const done = createTask(ws.ctx, { projectId: a, title: "2" }).id;
    moveTask(ws.ctx, { taskId: done, toStatus: "done", toIndex: 0 });
    const [pa, pb] = listProjects(ws.ctx, {}, NOW);
    expect([pa.taskCount, pa.pctDone, pb.taskCount]).toEqual([2, 50, 0]);
    expect(db.select().from(project).where(eq(project.id, b)).get()).toBeTruthy();
  });
});

describe("security: mass assignment and position bounds", () => {
  it("update ignores projectId/workspaceId/createdById/position, so a member cannot move a task or claim it to delete it", () => {
    const { ws, pid } = setup();
    const other = createProject(ws.ctx, { name: "Other" }).id;
    const m = addMember(ws, "member");
    const { id } = createTask(ws.ctx, { projectId: pid, title: "T" });
    const sneaky = { taskId: id, version: 1, title: "x", projectId: other, workspaceId: makeWorkspace().ctx.workspaceId, createdById: m.ctx.userId, position: -5 };
    updateTask(m.ctx, sneaky as Parameters<typeof updateTask>[1]);
    expect(row(id)).toMatchObject({ projectId: pid, workspaceId: ws.ctx.workspaceId, createdById: ws.ctx.userId, position: 0, title: "x" });
    expect(() => deleteTask(m.ctx, { taskId: id })).toThrowError(code("FORBIDDEN"));
  });

  it("move rejects negative index, unknown status and a version bump via input; huge index clamps", () => {
    const { ws, pid } = setup();
    const { id } = createTask(ws.ctx, { projectId: pid, title: "A" });
    expect(() => moveTask(ws.ctx, { taskId: id, toStatus: "todo", toIndex: -1 })).toThrowError(code("VALIDATION"));
    expect(() => moveTask(ws.ctx, { taskId: id, toStatus: "archived" as "todo", toIndex: 0 })).toThrowError(code("VALIDATION"));
    moveTask(ws.ctx, { taskId: id, toStatus: "blocked", toIndex: Number.MAX_SAFE_INTEGER, version: 999 } as Parameters<typeof moveTask>[1]);
    expect(row(id)).toMatchObject({ status: "blocked", position: 0, version: 2 });
  });
});
