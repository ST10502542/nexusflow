import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { TENANT_TABLES, activity, invite, member, notification, team } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { list as listActivity, logActivity } from "@/server/services/activity";
import { createInvite, listPending, revokeInvite } from "@/server/services/invites";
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

  it("every tenant table with an id column refuses cross-tenant get/update/remove", () => {
    const { a, bTeam, bInvite, bNotification, bActivity, bMemberRow } = seedTwo();
    const t = tenant(a.ctx);
    const cases = [
      [team, bTeam],
      [invite, bInvite],
      [notification, bNotification],
      [activity, bActivity],
      [member, bMemberRow],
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
