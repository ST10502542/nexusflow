import { eq, isNull } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { deleteSessions } from "@/server/db/identity";
import { invite, member, team, teamMember, user } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { forbidden } from "@/server/errors";
import { can, canChangeRole, canRemove, type Role } from "@/server/rbac";
import { logActivity } from "./activity";
import { notify } from "./notifications";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const userName = (t: ReturnType<typeof tenant>, userId: string) =>
  t.db.select({ name: user.name }).from(user).where(eq(user.id, userId)).get()?.name ?? "Unknown";

/** A removed or demoted inviter must not keep working links to re-enter the workspace. */
const revokeInvitesBy = (t: ReturnType<typeof tenant>, userId: string) =>
  t.db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(t.where(invite, eq(invite.createdById, userId), isNull(invite.usedAt), isNull(invite.revokedAt)))
    .run();

export function listEmployees(ctx: Ctx) {
  const t = tenant(ctx);
  const rows = t.db
    .select({ memberId: member.id, userId: user.id, name: user.name, email: user.email, role: member.role })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(t.where(member))
    .all();
  const memberships = t.db
    .select({ userId: teamMember.userId, id: team.id, name: team.name })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(t.where(teamMember))
    .all();
  return rows
    .map((r) => ({
      ...r,
      teams: memberships.filter((m) => m.userId === r.userId).map(({ id, name }) => ({ id, name })),
      openTaskCount: 0, // SLICE-4: count open tasks assigned to r.userId once the task table exists
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function changeRole(ctx: Ctx, input: { memberId: string; role: Exclude<Role, "owner"> }) {
  tenant(ctx).db.transaction((tx) => {
    const t = tenant(ctx, tx);
    const target = t.get(member, input.memberId);
    if (!canChangeRole(ctx.role, target.role, input.role)) throw forbidden();
    t.update(member, target.id, { role: input.role });
    if (!can(input.role, "invite.manage")) revokeInvitesBy(t, target.userId);
    logActivity(t, ctx, {
      action: "member.role_changed",
      itemType: "member",
      itemId: target.id,
      itemName: userName(t, target.userId),
      meta: { from: target.role, to: input.role },
    });
    notify(t, ctx, {
      recipientId: target.userId,
      type: "role_changed",
      text: `Your role was changed to ${cap(input.role)}`,
      href: "/team",
    });
  });
}

export function removeMember(ctx: Ctx, input: { memberId: string }) {
  tenant(ctx).db.transaction((tx) => {
    const t = tenant(ctx, tx);
    const target = t.get(member, input.memberId);
    if (!canRemove(ctx.role, target.role)) throw forbidden();
    const name = userName(t, target.userId);
    t.remove(member, target.id);
    deleteSessions(target.userId, tx);
    revokeInvitesBy(t, target.userId);
    tx.delete(teamMember).where(t.where(teamMember, eq(teamMember.userId, target.userId))).run();
    // SLICE-3/4: also null task.assigneeId and project.leadId for this user in this workspace (NB-3).
    logActivity(t, ctx, { action: "member.removed", itemType: "member", itemId: target.id, itemName: name });
  });
}
