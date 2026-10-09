import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { TENANT_TABLES, activity, attachment, comment, customer, deal, invite, member, notification, project, task, team } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { list as listActivity, logActivity } from "@/server/services/activity";
import { addAttachment, deleteAttachment, getAttachment } from "@/server/services/attachments";
import { addComment, deleteComment, editComment } from "@/server/services/comments";
import { createInvite, listPending, revokeInvite } from "@/server/services/invites";
import { createProject, deleteProject, getProject, listProjects, updateProject } from "@/server/services/projects";
import { createTask, deleteTask, getBoard, getTask, moveTask, myTasks, updateTask } from "@/server/services/tasks";
import { changeRole, listEmployees, removeMember } from "@/server/services/members";
import { list as listNotifications, markRead, notify } from "@/server/services/notifications";
import { createTeam, deleteTeam, listTeams, renameTeam, setTeamMembers } from "@/server/services/teams";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

const NF = expect.objectContaining({ code: "NOT_FOUND" });
const one = <T extends { workspaceId: unknown }>(rows: T[]) => rows[0];

/** a = Acme (owner only). b = Globex, with a member, team, invite, notification and activity entry. */
function seedTwo() {
  const a = makeWorkspace();
  const b = makeWorkspace();
  const bMember = addMember(b, "member");
  const bTeam = createTeam(b.ctx, { name: "Globex Team" }).id;
  setTeamMembers(b.ctx, { teamId: bTeam, userIds: [bMember.ctx.userId] });
  createInvite(b.ctx, { role: "member" });
  notify(tenant(b.ctx), b.ctx, { recipientId: bMember.ctx.userId, type: "task_assigned", text: "secret", href: "/x" });
  logActivity(tenant(b.ctx), b.ctx, { action: "project.created", itemType: "project", itemId: "p", itemName: "Globex Secret", projectId: "p" });
  const bProject = createProject(b.ctx, { name: "Globex Project", teamId: bTeam, leadId: bMember.ctx.userId }).id;
  const bTask = tenant(b.ctx).insert(task, { projectId: bProject, title: "secret", position: 0, createdById: b.ctx.userId }).id;
  const bCustomer = tenant(b.ctx).insert(customer, { name: "Globex Client" }).id;
  const bDeal = tenant(b.ctx).insert(deal, { customerId: bCustomer, title: "Globex Deal", valueCents: 500, stage: "won", closeDate: "2026-01-01" }).id;
  const bComment = addComment(b.ctx, { taskId: bTask, body: "secret comment" }).id;
  const bAttachment = tenant(b.ctx).insert(attachment, {
    taskId: bTask, uploaderId: b.ctx.userId, originalName: "s.pdf", storedName: `${crypto.randomUUID()}.pdf`, mimeType: "application/pdf", sizeBytes: 1,
  }).id;
  const ofB = <T extends { workspaceId: unknown; id: string }>(rows: T[]) => one(rows).id;
  return {
    a,
    b,
    bMember,
    bTeam,
    bInvite: db.select().from(invite).where(eq(invite.workspaceId, b.ctx.workspaceId)).get()!.id,
    bNotification: ofB(db.select().from(notification).where(eq(notification.workspaceId, b.ctx.workspaceId)).all()),
    bActivity: ofB(db.select().from(activity).where(eq(activity.workspaceId, b.ctx.workspaceId)).all()),
    bMemberRow: memberIdOf(bMember.ctx.userId),
    bProject,
    bTask,
    bCustomer,
    bDeal,
    bComment,
    bAttachment,
  };
}

describe("cross-tenant isolation (Acme ctx against Globex ids)", () => {
  it("member: changeRole and removeMember give NOT_FOUND and change nothing", () => {
    const { a, bMember, bMemberRow } = seedTwo();
    expect(() => changeRole(a.ctx, { memberId: bMemberRow, role: "manager" })).toThrowError(NF);
    expect(() => removeMember(a.ctx, { memberId: bMemberRow })).toThrowError(NF);
    expect(db.select().from(member).where(eq(member.id, bMemberRow)).get()?.role).toBe("member");
    expect(listEmployees(a.ctx).map((e) => e.userId)).not.toContain(bMember.ctx.userId);
  });

  it("team: rename, delete and setTeamMembers give NOT_FOUND; list shows only own", () => {
    const { a, bTeam } = seedTwo();
    const mine = addMember(a, "member");
    expect(() => renameTeam(a.ctx, { teamId: bTeam, name: "Hacked" })).toThrowError(NF);
    expect(() => deleteTeam(a.ctx, { teamId: bTeam })).toThrowError(NF);
    expect(() => setTeamMembers(a.ctx, { teamId: bTeam, userIds: [mine.ctx.userId] })).toThrowError(NF);
    expect(db.select().from(team).where(eq(team.id, bTeam)).get()?.name).toBe("Globex Team");
    expect(listTeams(a.ctx)).toEqual([]);
  });

  it("team: users of another workspace cannot be added to my team", () => {
    const { a, bMember } = seedTwo();
    const { id } = createTeam(a.ctx, { name: "Mine" });
    expect(() => setTeamMembers(a.ctx, { teamId: id, userIds: [bMember.ctx.userId] })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
  });

  it("invite: revoke gives NOT_FOUND and the invite stays valid; pending list is own only", () => {
    const { a, bInvite } = seedTwo();
    expect(() => revokeInvite(a.ctx, { inviteId: bInvite })).toThrowError(NF);
    expect(db.select().from(invite).where(eq(invite.id, bInvite)).get()?.revokedAt).toBeNull();
    expect(listPending(a.ctx)).toEqual([]);
  });

  it("notification: markRead gives NOT_FOUND; list shows only own", () => {
    const { a, bNotification } = seedTwo();
    expect(() => markRead(a.ctx, bNotification)).toThrowError(NF);
    expect(db.select().from(notification).where(eq(notification.id, bNotification)).get()?.readAt).toBeNull();
    expect(listNotifications(a.ctx)).toEqual({ unreadCount: 0, items: [] });
  });

  it("activity: list is own only; tenant get on another id is NOT_FOUND", () => {
    const { a, bActivity } = seedTwo();
    expect(listActivity(a.ctx).items).toEqual([]);
    expect(listActivity(a.ctx, { projectId: "p" }).items).toEqual([]);
    expect(() => tenant(a.ctx).get(activity, bActivity)).toThrowError(NF);
  });

  it("project: get, update, delete give NOT_FOUND; list shows only own; refs to B rows are refused", () => {
    const { a, b, bProject, bTeam, bCustomer, bMember } = seedTwo();
    expect(() => getProject(a.ctx, bProject)).toThrowError(NF);
    expect(() => updateProject(a.ctx, { projectId: bProject, name: "Hacked" })).toThrowError(NF);
    expect(() => deleteProject(a.ctx, { projectId: bProject })).toThrowError(NF);
    expect(listProjects(a.ctx)).toEqual([]);
    expect(listProjects(a.ctx, { teamId: bTeam })).toEqual([]);
    expect(listProjects(b.ctx)).toHaveLength(1);
    const mine = createProject(a.ctx, { name: "Mine" }).id;
    expect(() => updateProject(a.ctx, { projectId: mine, name: "Mine", teamId: bTeam })).toThrowError(NF);
    expect(() => updateProject(a.ctx, { projectId: mine, name: "Mine", customerId: bCustomer })).toThrowError(NF);
    expect(() => updateProject(a.ctx, { projectId: mine, name: "Mine", leadId: bMember.ctx.userId })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
    expect(db.select().from(project).where(eq(project.id, bProject)).get()?.name).toBe("Globex Project");
    expect(listActivity(a.ctx, { projectId: bProject }).items).toEqual([]);
  });

  it("project reads never show another workspace's team or customer name, even if a bad ref slipped in", () => {
    const { a, bTeam, bCustomer } = seedTwo();
    const id = crypto.randomUUID();
    // Simulates a ref that bypassed checkRefs (legacy row, future bug): the joins must still be workspace-pinned.
    db.insert(project).values({ id, workspaceId: a.ctx.workspaceId, name: "Bad refs", teamId: bTeam, customerId: bCustomer, createdById: a.ctx.userId }).run();
    const names = [getProject(a.ctx, id), ...listProjects(a.ctx)].flatMap((p) => [p.team?.name, p.customer?.name]);
    expect(names).not.toContain("Globex Team");
    expect(names).not.toContain("Globex Client");
  });

  it("task: get, board, update, move, delete give NOT_FOUND; myTasks is own; no tasks in foreign projects", () => {
    const { a, bProject, bTask, bMember } = seedTwo();
    expect(() => getTask(a.ctx, bTask)).toThrowError(NF);
    expect(() => getBoard(a.ctx, bProject)).toThrowError(NF);
    expect(() => updateTask(a.ctx, { taskId: bTask, version: 1, title: "Hacked" })).toThrowError(NF);
    expect(() => moveTask(a.ctx, { taskId: bTask, toStatus: "done", toIndex: 0 })).toThrowError(NF);
    expect(() => deleteTask(a.ctx, { taskId: bTask })).toThrowError(NF);
    expect(() => createTask(a.ctx, { projectId: bProject, title: "x" })).toThrowError(NF);
    const mine = createProject(a.ctx, { name: "Mine" }).id;
    expect(() => createTask(a.ctx, { projectId: mine, title: "x", assigneeId: bMember.ctx.userId })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
    expect(myTasks(a.ctx)).toEqual([]);
    expect(db.select().from(task).where(eq(task.id, bTask)).get()).toMatchObject({ title: "secret", status: "todo", version: 1 });
  });

  it("comment + attachment: add/edit/delete/download-lookup give NOT_FOUND; B task shows none to A", async () => {
    const { a, bTask, bComment, bAttachment } = seedTwo();
    expect(() => addComment(a.ctx, { taskId: bTask, body: "x" })).toThrowError(NF);
    expect(() => editComment(a.ctx, { commentId: bComment, body: "x" })).toThrowError(NF);
    expect(() => deleteComment(a.ctx, { commentId: bComment })).toThrowError(NF);
    expect(() => getAttachment(a.ctx, bAttachment)).toThrowError(NF);
    expect(() => deleteAttachment(a.ctx, { attachmentId: bAttachment })).toThrowError(NF);
    await expect(addAttachment(a.ctx, bTask, new File(["x"], "x.txt"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.select().from(comment).where(eq(comment.id, bComment)).get()?.body).toBe("secret comment");
    expect(db.select().from(attachment).where(eq(attachment.id, bAttachment)).get()).toBeTruthy();
  });

  it("every tenant table with an id column refuses cross-tenant get/update/remove", () => {
    const { a, bTeam, bInvite, bNotification, bActivity, bMemberRow, bProject, bTask, bCustomer, bDeal, bComment, bAttachment } = seedTwo();
    const t = tenant(a.ctx);
    const cases = [
      [team, bTeam],
      [invite, bInvite],
      [notification, bNotification],
      [activity, bActivity],
      [member, bMemberRow],
      [project, bProject],
      [task, bTask],
      [customer, bCustomer],
      [deal, bDeal],
      [comment, bComment],
      [attachment, bAttachment],
    ] as const;
    for (const [table, id] of cases) {
      expect(() => t.get(table, id)).toThrowError(NF);
      expect(() => t.update(table, id, { createdAt: new Date(0) })).toThrowError(NF);
      expect(() => t.remove(table, id)).toThrowError(NF);
    }
    // team_member has no id column; it is covered by the setTeamMembers cases above.
    expect(cases.length + 1).toBe(TENANT_TABLES.length);
  });
});
