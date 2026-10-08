import { describe, expect, it } from "vitest";
import { isTaskOverdue, projectHealth, rankBySeverity, severity } from "@/server/domain/risk";

const TODAY = "2026-06-15";
type T = { status: string; dueDate: string | null; assigneeId: string | null };
const task = (status = "todo", dueDate: string | null = null, assigneeId: string | null = "u1"): T => ({ status, dueDate, assigneeId });
const proj = (dueDate: string | null, status = "active") => ({ status, dueDate });
const done = (n: number) => Array.from({ length: n }, () => task("done"));
const open = (n: number) => Array.from({ length: n }, () => task("todo"));

describe("isTaskOverdue", () => {
  it("is true only for open tasks with a past due date", () => {
    expect(isTaskOverdue(task("todo", "2026-06-14"), TODAY)).toBe(true);
    expect(isTaskOverdue(task("todo", TODAY), TODAY)).toBe(false);
    expect(isTaskOverdue(task("done", "2026-06-01"), TODAY)).toBe(false);
    expect(isTaskOverdue(task("blocked", null), TODAY)).toBe(false);
  });
});

describe("projectHealth (Q15)", () => {
  it("overdue: due date before today", () => {
    const h = projectHealth(proj("2026-06-03"), [...done(9), ...open(1)], TODAY);
    expect(h).toMatchObject({ overdue: true, atRisk: true, daysOverdue: 12, pctDone: 90 });
  });

  it("due today is not overdue", () => {
    expect(projectHealth(proj(TODAY), done(1), TODAY)).toMatchObject({ overdue: false, atRisk: false, daysOverdue: 0 });
  });

  it("due within 7 days and under 50% done is at risk, but not overdue", () => {
    const h = projectHealth(proj("2026-06-20"), [...done(1), ...open(3)], TODAY);
    expect(h).toMatchObject({ overdue: false, dueSoonLowProgress: true, atRisk: true, pctDone: 25 });
  });

  it("due within 7 days at 50% done is fine; day 8 is out of the window", () => {
    expect(projectHealth(proj("2026-06-20"), [...done(2), ...open(2)], TODAY).atRisk).toBe(false);
    expect(projectHealth(proj("2026-06-22"), open(4), TODAY).dueSoonLowProgress).toBe(true); // +7 inclusive
    expect(projectHealth(proj("2026-06-23"), open(4), TODAY).dueSoonLowProgress).toBe(false);
  });

  it("one blocked task makes it at risk", () => {
    const h = projectHealth(proj("2026-09-01"), [task("blocked"), ...done(5)], TODAY);
    expect(h).toMatchObject({ blocked: 1, atRisk: true, overdue: false });
  });

  it("three overdue tasks make it at risk; two do not", () => {
    const late = (n: number) => Array.from({ length: n }, () => task("in_progress", "2026-06-01"));
    expect(projectHealth(proj("2026-09-01"), [...late(3), ...done(9)], TODAY)).toMatchObject({ overdueTasks: 3, atRisk: true });
    expect(projectHealth(proj("2026-09-01"), [...late(2), ...done(9)], TODAY)).toMatchObject({ overdueTasks: 2, atRisk: false });
  });

  it("a completed project is never overdue or at risk (AC-S3-6)", () => {
    const h = projectHealth(proj("2026-01-01", "completed"), [task("blocked", "2026-01-01")], TODAY);
    expect(h).toMatchObject({ overdue: false, atRisk: false, daysOverdue: 0, dueSoonLowProgress: false, blocked: 1 });
  });

  it("no due date is never overdue or due soon", () => {
    expect(projectHealth(proj(null), open(2), TODAY)).toMatchObject({ overdue: false, dueSoonLowProgress: false, atRisk: false });
  });

  it("no tasks: pctDone 0, noTasks true, and the due-soon rule applies", () => {
    const h = projectHealth(proj("2026-06-18"), [], TODAY);
    expect(h).toMatchObject({ pctDone: 0, noTasks: true, dueSoonLowProgress: true, atRisk: true, topAssignee: null });
    expect(projectHealth(proj("2026-09-18"), [], TODAY)).toMatchObject({ noTasks: true, atRisk: false });
  });

  it("unassigned and topAssignee count open tasks only", () => {
    const tasks = [
      task("todo", null, "a"),
      task("in_progress", null, "b"),
      task("todo", null, "b"),
      task("done", null, "a"),
      task("done", null, "a"),
      task("todo", null, null),
    ];
    const h = projectHealth(proj(null), tasks, TODAY);
    expect(h.unassigned).toBe(1);
    expect(h.topAssignee).toEqual({ userId: "b", openCount: 2 });
  });

  it("topAssignee ties resolve by user id", () => {
    const h = projectHealth(proj(null), [task("todo", null, "z"), task("todo", null, "a")], TODAY);
    expect(h.topAssignee?.userId).toBe("a");
  });
});

describe("severity ranking", () => {
  it("weights each factor and ranks by severity then name", () => {
    const h = projectHealth(proj("2026-06-03"), [task("blocked", "2026-06-01", null), task("blocked", "2026-06-01", "u1")], TODAY);
    // 12*2 + 2*5 + 2*3 + 1 unassigned
    expect(severity(h)).toBe(24 + 10 + 6 + 1);
    const calm = projectHealth(proj(null), [], TODAY);
    const items = [
      { name: "B", health: calm },
      { name: "Z", health: h },
      { name: "A", health: calm },
    ];
    expect(rankBySeverity(items).map((x) => x.name)).toEqual(["Z", "A", "B"]);
    expect(rankBySeverity(items)).not.toBe(items);
  });

  it("due-soon-low-progress adds 10", () => {
    expect(severity(projectHealth(proj("2026-06-16"), open(2).map((t) => ({ ...t, assigneeId: "u" })), TODAY))).toBe(10);
  });
});
