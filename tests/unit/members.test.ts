import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, member, project, session, task, team, teamMember, user } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { createProject } from "@/server/services/projects";
import { listEmployees, removeMember } from "@/server/services/members";
import { createTeam, deleteTeam, listTeams, renameTeam, setTeamMembers } from "@/server/services/teams";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

describe("employees and teams", () => {
  it("lists name, email, role, teams and open task count", () => {
    const ws = makeWorkspace();
    const m = addMember(ws, "member");
    const { id } = createTeam(ws.ctx, { name: "Design" });
    setTeamMembers(ws.ctx, { teamId: id, userIds: [m.ctx.userId] });
    const e = listEmployees(ws.ctx).find((x) => x.userId === m.ctx.userId)!;
    expect(e).toMatchObject({ name: m.ctx.userName, role: "member", teams: [{ id, name: "Design" }], openTaskCount: 0 });
    expect(e.email).toContain("@");
    expect(listEmployees(ws.ctx)).toHaveLength(2);
  });

  it("team names are unique case-insensitively", () => {
    const ws = makeWorkspace();
    createTeam(ws.ctx, { name: "Dev" });
    expect(() => createTeam(ws.ctx, { name: " dev " })).toThrowError(expect.objectContaining({ code: "CONFLICT", message: "A team with this name already exists" }));
    const { id } = createTeam(ws.ctx, { name: "Ops" });
    expect(() => renameTeam(ws.ctx, { teamId: id, name: "DEV" })).toThrowError(expect.objectContaining({ code: "CONFLICT" }));
    renameTeam(ws.ctx, { teamId: id, name: "Operations" });
    expect(listTeams(ws.ctx).map((t) => t.name)).toEqual(["Dev", "Operations"]);
    // the same name is fine in another workspace
    expect(() => createTeam(makeWorkspace().ctx, { name: "Dev" })).not.toThrow();
  });

  it("setTeamMembers replaces the set and rejects non-members", () => {
    const ws = makeWorkspace();
    const a = addMember(ws, "member");
    const b = addMember(ws, "member");
    const { id } = createTeam(ws.ctx, { name: "T" });
    setTeamMembers(ws.ctx, { teamId: id, userIds: [a.ctx.userId, a.ctx.userId, b.ctx.userId] });
    expect(listTeams(ws.ctx)[0].members).toHaveLength(2);
    setTeamMembers(ws.ctx, { teamId: id, userIds: [b.ctx.userId] });
    expect(listTeams(ws.ctx)[0].members.map((m) => m.userId)).toEqual([b.ctx.userId]);
    const outsider = makeWorkspace();
    expect(() => setTeamMembers(ws.ctx, { teamId: id, userIds: [outsider.ctx.userId] })).toThrowError(
      expect.objectContaining({ code: "VALIDATION" }),
    );
    expect(listTeams(ws.ctx)[0].members).toHaveLength(1); // unchanged after the failed replace
  });

  it("deleteTeam removes the team and its memberships and nothing else", () => {
    const ws = makeWorkspace();
    const a = addMember(ws, "member");
    const { id } = createTeam(ws.ctx, { name: "Gone" });
    setTeamMembers(ws.ctx, { teamId: id, userIds: [a.ctx.userId] });
    deleteTeam(ws.ctx, { teamId: id });
    expect(db.select().from(team).where(eq(team.id, id)).get()).toBeUndefined();
    expect(db.select({ n: count() }).from(teamMember).where(eq(teamMember.teamId, id)).get()!.n).toBe(0);
    expect(listEmployees(ws.ctx)).toHaveLength(2);
  });
});

describe("removeMember", () => {
  it("deletes member, sessions and team links; keeps the user and activity names", () => {
    const ws = makeWorkspace();
    const victim = addMember(ws, "member");
    const { id } = createTeam(ws.ctx, { name: "T" });
    setTeamMembers(ws.ctx, { teamId: id, userIds: [victim.ctx.userId] });
    db.insert(session)
      .values({ id: "s1", token: "tok-" + victim.ctx.userId, userId: victim.ctx.userId, expiresAt: new Date(Date.now() + 1e6) })
      .run();

    removeMember(ws.ctx, { memberId: memberIdOf(victim.ctx.userId) });

    expect(db.select().from(member).where(eq(member.userId, victim.ctx.userId)).get()).toBeUndefined();
    expect(db.select().from(session).where(eq(session.userId, victim.ctx.userId)).all()).toHaveLength(0);
    expect(db.select().from(teamMember).where(eq(teamMember.userId, victim.ctx.userId)).all()).toHaveLength(0);
    expect(db.select().from(user).where(eq(user.id, victim.ctx.userId)).get()?.name).toBe(victim.ctx.userName);
    const log = db.select().from(activity).where(eq(activity.workspaceId, ws.ctx.workspaceId)).all();
    expect(log).toMatchObject([{ action: "member.removed", actorName: ws.ctx.userName, itemName: victim.ctx.userName }]);
  });

  it("nulls the removed user's project lead and task assignee in this workspace only (NB-3)", () => {
    const ws = makeWorkspace();
    const victim = addMember(ws, "member");
    const keep = addMember(ws, "member");
    const p = createProject(ws.ctx, { name: "P", leadId: victim.ctx.userId }).id;
    const kept = createProject(ws.ctx, { name: "K", leadId: keep.ctx.userId }).id;
    const mk = (assigneeId: string) =>
      tenant(ws.ctx).insert(task, { projectId: p, title: "t", position: 0, createdById: ws.ctx.userId, assigneeId }).id;
    const t1 = mk(victim.ctx.userId);
    const t2 = mk(keep.ctx.userId);

    removeMember(ws.ctx, { memberId: memberIdOf(victim.ctx.userId) });

    expect(db.select().from(project).where(eq(project.id, p)).get()?.leadId).toBeNull();
    expect(db.select().from(project).where(eq(project.id, kept)).get()?.leadId).toBe(keep.ctx.userId);
    expect(db.select().from(task).where(eq(task.id, t1)).get()?.assigneeId).toBeNull();
    expect(db.select().from(task).where(eq(task.id, t2)).get()?.assigneeId).toBe(keep.ctx.userId);
  });
});
