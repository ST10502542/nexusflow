import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { member, user, workspace } from "@/server/db/schema";
import type { Ctx } from "@/server/context";
import type { Role } from "@/server/rbac";

let n = 0;

/** Inserts user + workspace + member directly (no Better Auth) and returns an owner-by-default ctx. */
export function makeWorkspace({ role = "owner", tz = "UTC" }: { role?: Role; tz?: string } = {}) {
  const i = ++n;
  const userId = crypto.randomUUID();
  const workspaceId = crypto.randomUUID();
  db.insert(user).values({ id: userId, name: `User ${i}`, email: `u${i}-${userId}@test.dev` }).run();
  db.insert(workspace).values({ id: workspaceId, name: `Workspace ${i}`, slug: `ws-${i}-${workspaceId}`, timezone: tz }).run();
  db.insert(member).values({ workspaceId, userId, role }).run();
  const ctx: Ctx = { userId, userName: `User ${i}`, workspaceId, workspaceName: `Workspace ${i}`, role, timezone: tz };
  return { ctx };
}

/** Adds another member to an existing workspace and returns their ctx. */
export function addMember(ws: { ctx: Ctx }, role: Role) {
  const i = ++n;
  const userId = crypto.randomUUID();
  db.insert(user).values({ id: userId, name: `User ${i}`, email: `u${i}-${userId}@test.dev` }).run();
  db.insert(member).values({ workspaceId: ws.ctx.workspaceId, userId, role }).run();
  return { ctx: { ...ws.ctx, userId, userName: `User ${i}`, role } as Ctx };
}

/** member.id for a user (the id the team/role actions take). */
export const memberIdOf = (userId: string) => db.select().from(member).where(eq(member.userId, userId)).get()!.id;
