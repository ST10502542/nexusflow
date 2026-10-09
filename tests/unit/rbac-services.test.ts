import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { invite, member, project, task, team } from "@/server/db/schema";
import { createProject, deleteProject, updateProject } from "@/server/services/projects";
import { createTask, deleteTask, moveTask, updateTask } from "@/server/services/tasks";
import { createInvite, revokeInvite } from "@/server/services/invites";
import { changeRole, removeMember } from "@/server/services/members";
import { createTeam, deleteTeam, renameTeam, setTeamMembers } from "@/server/services/teams";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

const forbiddenErr = expect.objectContaining({ code: "FORBIDDEN" });
const roleOf = (userId: string) => db.select().from(member).where(eq(member.userId, userId)).get()?.role;
const firstInvite = (workspaceId: string) => db.select().from(invite).where(eq(invite.workspaceId, workspaceId)).get()!;

describe("rbac through services: every no cell", () => {
  for (const role of ["manager", "member"] as const) {
    it(`${role} cannot invite, revoke, remove, change roles or manage teams`, () => {
      const ws = makeWorkspace();
      const actor = addMember(ws, role);
      const target = addMember(ws, "member");
      const { id: teamId } = createTeam(ws.ctx, { name: "T" });
      createInvite(ws.ctx, { role: "member" });
      const inviteId = firstInvite(ws.ctx.workspaceId).id;
      const mid = memberIdOf(target.ctx.userId);

      expect(() => createInvite(actor.ctx, { role: "member" })).toThrowError(forbiddenErr);
      expect(() => revokeInvite(actor.ctx, { inviteId })).toThrowError(forbiddenErr);
      expect(() => removeMember(actor.ctx, { memberId: mid })).toThrowError(forbiddenErr);
      expect(() => changeRole(actor.ctx, { memberId: mid, role: "manager" })).toThrowError(forbiddenErr);
      expect(() => createTeam(actor.ctx, { name: "X" })).toThrowError(forbiddenErr);
      expect(() => renameTeam(actor.ctx, { teamId, name: "Y" })).toThrowError(forbiddenErr);
      expect(() => deleteTeam(actor.ctx, { teamId })).toThrowError(forbiddenErr);
      expect(() => setTeamMembers(actor.ctx, { teamId, userIds: [] })).toThrowError(forbiddenErr);

      expect(roleOf(target.ctx.userId)).toBe("member");
      expect(db.select().from(team).where(eq(team.id, teamId)).get()?.name).toBe("T");
      expect(firstInvite(ws.ctx.workspaceId).revokedAt).toBeNull();
    });
  }

  it("admin cannot invite an admin, remove an admin or the owner, or change an admin or owner role", () => {
    const ws = makeWorkspace();
    const admin = addMember(ws, "admin");
    const other = addMember(ws, "admin");
    const m = addMember(ws, "member");
    expect(() => createInvite(admin.ctx, { role: "admin" })).toThrowError(forbiddenErr);
    expect(() => removeMember(admin.ctx, { memberId: memberIdOf(other.ctx.userId) })).toThrowError(forbiddenErr);
    expect(() => removeMember(admin.ctx, { memberId: memberIdOf(ws.ctx.userId) })).toThrowError(forbiddenErr);
    expect(() => changeRole(admin.ctx, { memberId: memberIdOf(other.ctx.userId), role: "member" })).toThrowError(forbiddenErr);
    expect(() => changeRole(admin.ctx, { memberId: memberIdOf(ws.ctx.userId), role: "member" })).toThrowError(forbiddenErr);
    expect(() => changeRole(admin.ctx, { memberId: memberIdOf(m.ctx.userId), role: "admin" })).toThrowError(forbiddenErr);
    expect(roleOf(other.ctx.userId)).toBe("admin");
    expect(roleOf(ws.ctx.userId)).toBe("owner");
    expect(roleOf(m.ctx.userId)).toBe("member");
  });

  it("owner cannot demote or remove self (exactly one owner)", () => {
    const ws = makeWorkspace();
    const self = memberIdOf(ws.ctx.userId);
    expect(() => changeRole(ws.ctx, { memberId: self, role: "admin" })).toThrowError(forbiddenErr);
    expect(() => removeMember(ws.ctx, { memberId: self })).toThrowError(forbiddenErr);
    expect(roleOf(ws.ctx.userId)).toBe("owner");
  });
});

describe("rbac through services: the yes cells", () => {
  it("owner invites any role, changes roles, removes, manages teams", () => {
    const ws = makeWorkspace();
    for (const r of ["admin", "manager", "member"] as const) expect(() => createInvite(ws.ctx, { role: r })).not.toThrow();
    const m = addMember(ws, "member");
    changeRole(ws.ctx, { memberId: memberIdOf(m.ctx.userId), role: "admin" });
    expect(roleOf(m.ctx.userId)).toBe("admin");
    removeMember(ws.ctx, { memberId: memberIdOf(m.ctx.userId) });
    expect(roleOf(m.ctx.userId)).toBeUndefined();
    const { id } = createTeam(ws.ctx, { name: "A" });
    renameTeam(ws.ctx, { teamId: id, name: "B" });
    deleteTeam(ws.ctx, { teamId: id });
  });

  it("admin invites manager/member, acts on manager/member, manages teams, revokes", () => {
    const ws = makeWorkspace();
    const admin = addMember(ws, "admin");
    for (const r of ["manager", "member"] as const) expect(() => createInvite(admin.ctx, { role: r })).not.toThrow();
    const m = addMember(ws, "member");
    changeRole(admin.ctx, { memberId: memberIdOf(m.ctx.userId), role: "manager" });
    expect(roleOf(m.ctx.userId)).toBe("manager");
    removeMember(admin.ctx, { memberId: memberIdOf(m.ctx.userId) });
    const { id } = createTeam(admin.ctx, { name: "A" });
    setTeamMembers(admin.ctx, { teamId: id, userIds: [] });
    deleteTeam(admin.ctx, { teamId: id });
    expect(() => revokeInvite(admin.ctx, { inviteId: firstInvite(ws.ctx.workspaceId).id })).not.toThrow();
  });
});

describe("rbac through services: project cells (AC-S3-5)", () => {
  it("member cannot create, edit or delete projects; owner, admin and manager can", () => {
    const ws = makeWorkspace();
    const member_ = addMember(ws, "member");
    const { id } = createProject(ws.ctx, { name: "P" });
    expect(() => createProject(member_.ctx, { name: "X" })).toThrowError(forbiddenErr);
    expect(() => updateProject(member_.ctx, { projectId: id, name: "Hacked" })).toThrowError(forbiddenErr);
    expect(() => deleteProject(member_.ctx, { projectId: id })).toThrowError(forbiddenErr);
    expect(db.select().from(project).where(eq(project.workspaceId, ws.ctx.workspaceId)).all()).toMatchObject([{ name: "P" }]);

    for (const role of ["admin", "manager"] as const) {
      const actor = addMember(ws, role);
      const pid = createProject(actor.ctx, { name: role }).id;
      updateProject(actor.ctx, { projectId: pid, name: `${role}2` });
      deleteProject(actor.ctx, { projectId: pid });
    }
    expect(db.select().from(project).where(eq(project.workspaceId, ws.ctx.workspaceId)).all()).toHaveLength(1);
  });
});

describe("rbac through services: task cells (AC-S4-6)", () => {
  it("every role may create, edit and move; delete is creator or manager+ only", () => {
    const ws = makeWorkspace();
    const { id: pid } = createProject(ws.ctx, { name: "P" });
    const creator = addMember(ws, "member");
    const { id } = createTask(creator.ctx, { projectId: pid, title: "T" });
    for (const role of ["admin", "manager", "member"] as const) {
      const actor = addMember(ws, role);
      const { version } = updateTask(actor.ctx, { taskId: id, version: db.select().from(task).where(eq(task.id, id)).get()!.version, title: role });
      moveTask(actor.ctx, { taskId: id, toStatus: "in_progress", toIndex: 0 });
      expect(version).toBeGreaterThan(1);
    }
    const other = addMember(ws, "member");
    expect(() => deleteTask(other.ctx, { taskId: id })).toThrowError(forbiddenErr);
    expect(db.select().from(task).where(eq(task.id, id)).all()).toHaveLength(1);
    deleteTask(addMember(ws, "admin").ctx, { taskId: id });
    expect(db.select().from(task).where(eq(task.workspaceId, ws.ctx.workspaceId)).all()).toHaveLength(0);
  });
});
