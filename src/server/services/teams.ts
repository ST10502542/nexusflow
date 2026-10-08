import { eq } from "drizzle-orm";
import type { Ctx } from "@/server/context";
import { team, teamMember, user } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { conflict } from "@/server/errors";
import { assertCan } from "@/server/rbac";

const DUP = "A team with this name already exists";
const key = (name: string) => name.trim().toLowerCase();
const isUnique = (e: unknown) => (e as { code?: string })?.code === "SQLITE_CONSTRAINT_UNIQUE";

export function listTeams(ctx: Ctx) {
  const t = tenant(ctx);
  const teams = t.list(team).sort((a, b) => a.name.localeCompare(b.name));
  const members = t.db
    .select({ teamId: teamMember.teamId, userId: user.id, name: user.name })
    .from(teamMember)
    .innerJoin(user, eq(user.id, teamMember.userId))
    .where(t.where(teamMember))
    .all();
  return teams.map((x) => ({
    id: x.id,
    name: x.name,
    members: members.filter((m) => m.teamId === x.id).map((m) => ({ userId: m.userId, name: m.name })),
  }));
}

export function createTeam(ctx: Ctx, input: { name: string }) {
  assertCan(ctx, "team.manage");
  try {
    return { id: tenant(ctx).insert(team, { name: input.name.trim(), nameKey: key(input.name) }).id };
  } catch (e) {
    throw isUnique(e) ? conflict(DUP) : e;
  }
}

export function renameTeam(ctx: Ctx, input: { teamId: string; name: string }) {
  assertCan(ctx, "team.manage");
  try {
    tenant(ctx).update(team, input.teamId, { name: input.name.trim(), nameKey: key(input.name) });
  } catch (e) {
    throw isUnique(e) ? conflict(DUP) : e;
  }
}

/** team_member rows cascade; projects.teamId is set null by its FK once projects exist. */
export function deleteTeam(ctx: Ctx, input: { teamId: string }) {
  assertCan(ctx, "team.manage");
  tenant(ctx).remove(team, input.teamId);
}

/** Replaces the team's member set. */
export function setTeamMembers(ctx: Ctx, input: { teamId: string; userIds: string[] }) {
  assertCan(ctx, "team.manage");
  const userIds = [...new Set(input.userIds)];
  tenant(ctx).db.transaction((tx) => {
    const t = tenant(ctx, tx);
    t.get(team, input.teamId);
    for (const id of userIds) t.assertMember(id);
    tx.delete(teamMember).where(t.where(teamMember, eq(teamMember.teamId, input.teamId))).run();
    if (userIds.length) {
      tx.insert(teamMember)
        .values(userIds.map((userId) => ({ teamId: input.teamId, userId, workspaceId: ctx.workspaceId })))
        .run();
    }
  });
}
