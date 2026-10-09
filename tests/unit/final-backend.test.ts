import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, notification } from "@/server/db/schema";
import { clientIp } from "@/server/client-ip";
import { DEMO_SLUG } from "@/server/seed/data";
import { assertTaskInWorkspace } from "@/server/services/attachments";
import { createCustomer, listCustomers } from "@/server/services/customers";
import { createDeal, updateDeal } from "@/server/services/deals";
import { createInvite, revokeInvite } from "@/server/services/invites";
import { changeRole, removeMember } from "@/server/services/members";
import { createProject, listProjects, updateProject } from "@/server/services/projects";
import { createTask } from "@/server/services/tasks";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

const forbiddenDemo = expect.objectContaining({ code: "FORBIDDEN", message: "Disabled in the demo workspace" });

describe("demo workspace protections", () => {
  const demo = () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    const ctx = { ...ws.ctx, workspaceSlug: DEMO_SLUG };
    return { ctx, memberId: memberIdOf(m.ctx.userId) };
  };

  it("blocks role changes, member removal and invite create/revoke with a clear message", () => {
    const { ctx, memberId } = demo();
    expect(() => changeRole(ctx, { memberId, role: "manager" })).toThrowError(forbiddenDemo);
    expect(() => removeMember(ctx, { memberId })).toThrowError(forbiddenDemo);
    expect(() => createInvite(ctx, { role: "member" })).toThrowError(forbiddenDemo);
    expect(() => revokeInvite(ctx, { inviteId: "x" })).toThrowError(forbiddenDemo);
  });

  it("still allows normal project, task and CRM edits", () => {
    const { ctx } = demo();
    const { id } = createProject(ctx, { name: "Demo edit" });
    updateProject(ctx, { projectId: id, name: "Demo edit 2" });
    expect(createTask(ctx, { projectId: id, title: "T" }).id).toBeTruthy();
    expect(createCustomer(ctx, { name: "C" }).id).toBeTruthy();
  });

  it("other workspaces are unaffected", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    changeRole(ws.ctx, { memberId: memberIdOf(m.ctx.userId), role: "manager" });
    expect(createInvite(ws.ctx, { role: "member" }).url).toContain("/invite/");
  });
});

describe("changeRole to the same role", () => {
  it("is a no-op: no activity, no notification", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "manager");
    changeRole(ws.ctx, { memberId: memberIdOf(m.ctx.userId), role: "manager" });
    expect(db.select().from(activity).where(and(eq(activity.workspaceId, ws.ctx.workspaceId), eq(activity.action, "member.role_changed"))).all()).toHaveLength(0);
    expect(db.select().from(notification).where(eq(notification.recipientId, m.ctx.userId)).all()).toHaveLength(0);
  });
});

describe("clientIp", () => {
  // A client sends "x-forwarded-for: 1.2.3.4"; an appending proxy adds the real peer address on the right.
  const h = new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" });
  it("ignores x-forwarded-for unless TRUST_PROXY is on", () => {
    expect(clientIp(h, false)).toBe("shared");
    expect(clientIp(new Headers(), true)).toBe("shared");
  });
  it("uses the proxy-written (rightmost) entry, so a client-supplied prefix cannot pick the key", () => {
    expect(clientIp(h, true)).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.7" }), true)).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7" }), true)).toBe("203.0.113.7");
  });
});

describe("small backend fixes", () => {
  it("customer search is Unicode case-insensitive", () => {
    const { ctx } = makeWorkspace();
    createCustomer(ctx, { name: "Éclair Ltd" });
    createCustomer(ctx, { name: "Other" });
    expect(listCustomers(ctx, { q: "éCLAIR" }).map((c) => c.name)).toEqual(["Éclair Ltd"]);
  });

  it("updateDeal returns the previous customer id so both pages can be revalidated", () => {
    const { ctx } = makeWorkspace();
    const a = createCustomer(ctx, { name: "A" }).id;
    const b = createCustomer(ctx, { name: "B" }).id;
    const dealId = createDeal(ctx, { customerId: a, title: "D", value: "1" }).id;
    expect(updateDeal(ctx, { dealId, customerId: b, title: "D", value: "1" })).toEqual({ previousCustomerId: a });
  });

  it("projects sort case-insensitively", () => {
    const { ctx } = makeWorkspace();
    for (const name of ["banana", "Apple", "cherry"]) createProject(ctx, { name });
    expect(listProjects(ctx).map((p) => p.name)).toEqual(["Apple", "banana", "cherry"]);
  });

  it("updateProject rejects due before start in the service", () => {
    const { ctx } = makeWorkspace();
    const { id } = createProject(ctx, { name: "P" });
    expect(() => updateProject(ctx, { projectId: id, name: "P", startDate: "2026-02-01", dueDate: "2026-01-01" })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
  });

  it("assertTaskInWorkspace is NOT_FOUND for a foreign task", () => {
    const a = makeWorkspace();
    const b = makeWorkspace();
    const tid = createTask(a.ctx, { projectId: createProject(a.ctx, { name: "P" }).id, title: "T" }).id;
    expect(() => assertTaskInWorkspace(a.ctx, tid)).not.toThrow();
    expect(() => assertTaskInWorkspace(b.ctx, tid)).toThrowError(expect.objectContaining({ code: "NOT_FOUND" }));
  });
});

describe("assistant risk lines", () => {
  it("format a due-soon date like the rest of the app", async () => {
    const { summarize } = await import("@/server/assistant/summarize");
    const health = { overdue: false, dueSoonLowProgress: true, daysOverdue: 0, pctDone: 10, blocked: 0, overdueTasks: 0, unassigned: 0, noTasks: false, topAssignee: null };
    const [line] = summarize([{ id: "1", name: "P", dueDate: "2026-06-20", health: health as never, topName: null }]);
    expect(line).toBe("1. P: due Jun 20, 2026, 10% done.");
  });
});
