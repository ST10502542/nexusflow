import { and, count, eq, isNull, ne } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { deleteSessions } from "@/server/db/identity";
import { invite, member, project, task, team, teamMember, user } from "@/server/db/schema";
import { tenant, type Tenant } from "@/server/db/tenant";
import { forbidden } from "@/server/errors";
import { assertNotDemo, can, canChangeRole, canRemove, type Role } from "@/server/rbac";
import { logActivity } from "./activity";
import { notify } from "./notifications";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// Scoped through member, so a user id from another workspace gives "Unknown".
const userName = (t: Tenant, userId: string) =>
  t.select({ name: user.name }, member, eq(member.userId, userId)).innerJoin(user, eq(user.id, member.userId)).get()?.name ?? "Unknown";

/** A removed or demoted inviter must not keep working links to re-enter the workspace. */
const revokeInvitesBy = (t: Tenant, userId: string) =>
  t.updateWhere(invite, { revokedAt: new Date() }, eq(invite.createdById, userId), isNull(invite.usedAt), isNull(invite.revokedAt));

export function listEmployees(ctx: Ctx) {
  const t = tenant(ctx);
  const rows = t
    .select({ memberId: member.id, userId: user.id, name: user.name, email: user.email, role: member.role }, member)
    .innerJoin(user, eq(user.id, member.userId))
    .all();
  const memberships = t
    .select({ userId: teamMember.userId, id: team.id, name: team.name }, teamMember)
    .innerJoin(team, and(eq(team.id, teamMember.teamId), eq(team.workspaceId, teamMember.workspaceId)))
    .all();
  const teamsOf = new Map<string, { id: string; name: string }[]>();
  for (const m of memberships) teamsOf.set(m.userId, [...(teamsOf.get(m.userId) ?? []), { id: m.id, name: m.name }]);
  const open = new Map(
    t
      .select({ userId: task.assigneeId, n: count() }, task, ne(task.status, "done"))
      .groupBy(task.assigneeId)
      .all()
      .map((r) => [r.userId, r.n]),
  );
  return rows
    .map((r) => ({
      ...r,
      teams: teamsOf.get(r.userId) ?? [],
      openTaskCount: open.get(r.userId) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function changeRole(ctx: Ctx, input: { memberId: string; role: Exclude<Role, "owner"> }) {
  assertNotDemo(ctx);
  tenant(ctx).transaction((t) => {
    const target = t.get(member, input.memberId);
    if (!canChangeRole(ctx.role, target.role, input.role)) throw forbidden();
    if (target.role === input.role) return; // same role: no write, no activity, no notification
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
  assertNotDemo(ctx);
  tenant(ctx).transaction((t) => {
    const target = t.get(member, input.memberId);
    if (!canRemove(ctx.role, target.role)) throw forbidden();
    const name = userName(t, target.userId);
    t.remove(member, target.id);
    deleteSessions(target.userId, t);
    revokeInvitesBy(t, target.userId);
    t.deleteWhere(teamMember, eq(teamMember.userId, target.userId));
    t.updateWhere(project, { leadId: null }, eq(project.leadId, target.userId));
    t.updateWhere(task, { assigneeId: null }, eq(task.assigneeId, target.userId));
    logActivity(t, ctx, { action: "member.removed", itemType: "member", itemId: target.id, itemName: name });
  });
}
