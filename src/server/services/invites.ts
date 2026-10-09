import { createHash, randomBytes } from "node:crypto";
import { gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/server/auth";
import type { Ctx } from "@/server/context";
import { claimInvite, deleteUser, findInviteByHash, findUserByEmail, unclaimInvite } from "@/server/db/identity";
import { invite, member } from "@/server/db/schema";
import { tenant } from "@/server/db/tenant";
import { conflict, forbidden, validation } from "@/server/errors";
import { assertCan, assertNotDemo, canInviteRole } from "@/server/rbac";
import { logActivity } from "./activity";
import { isDemoDomain } from "@/server/seed/data";

const DAY = 86_400_000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const INVALID = "This invite is no longer valid";
const HAS_ACCOUNT = "This email already has an account";

export const acceptInviteSchema = z.object({
  token: z.string().min(1).max(200),
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.email("Enter a valid email address").refine((e) => !isDemoDomain(e), "This email domain is reserved for the demo"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128, "Password must be at most 128 characters"),
});

/** The raw token is returned once (inside the url); only its sha256 is stored. */
export function createInvite(ctx: Ctx, input: { role: "admin" | "manager" | "member" }, now = new Date()) {
  assertNotDemo(ctx);
  assertCan(ctx, "invite.manage");
  if (!canInviteRole(ctx.role, input.role)) throw forbidden();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + 7 * DAY);
  tenant(ctx).insert(invite, { tokenHash: hash(token), role: input.role, createdById: ctx.userId, expiresAt });
  return { url: `/invite/${token}`, expiresAt };
}

export function revokeInvite(ctx: Ctx, input: { inviteId: string }, now = new Date()) {
  assertNotDemo(ctx);
  assertCan(ctx, "invite.manage");
  tenant(ctx).update(invite, input.inviteId, { revokedAt: now }, isNull(invite.usedAt), isNull(invite.revokedAt));
}

export function listPending(ctx: Ctx, now = new Date()) {
  assertCan(ctx, "invite.manage");
  return tenant(ctx)
    .list(invite, isNull(invite.usedAt), isNull(invite.revokedAt), gt(invite.expiresAt, now))
    .map(({ id, role, createdAt, expiresAt }) => ({ id, role, createdAt, expiresAt }))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Public. Never reveals why an invite is invalid. */
export function getInviteState(token: string, now = new Date()) {
  const inv = findInviteByHash(hash(token));
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt <= now) return { state: "invalid" as const };
  return { state: "valid" as const, workspaceName: inv.workspaceName, role: inv.role };
}

/** Public. Creates the user and member. No session is created; the action signs in afterwards. */
export async function acceptInvite(input: z.input<typeof acceptInviteSchema>, now = new Date()) {
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) throw validation(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { token, name, email, password } = parsed.data;

  const inv = claimInvite(hash(token), now);
  if (!inv) throw conflict(INVALID);

  let userId: string | undefined;
  try {
    if (findUserByEmail(email)) throw conflict(HAS_ACCOUNT);
    try {
      userId = (await auth.api.signUpEmail({ body: { name, email, password } })).user.id;
    } catch (e) {
      if (findUserByEmail(email)) throw conflict(HAS_ACCOUNT);
      throw e;
    }
    // Better Auth answers a duplicate email with a synthetic user, so confirm the row is real.
    if (findUserByEmail(email)?.id !== userId) {
      userId = undefined; // not ours: must not be deleted below
      throw conflict(HAS_ACCOUNT);
    }
    const newUserId = userId;
    const ctx = { workspaceId: inv.workspaceId, userId: newUserId, userName: name };
    tenant(ctx).transaction((t) => {
      const m = t.insert(member, { userId: newUserId, role: inv.role });
      t.update(invite, inv.id, { usedByUserId: newUserId });
      logActivity(t, ctx, { action: "member.joined", itemType: "member", itemId: m.id, itemName: name, meta: { role: inv.role } });
    });
    return { userId: newUserId, workspaceId: inv.workspaceId };
  } catch (e) {
    unclaimInvite(inv.id); // the invite stays usable after any failure
    if (userId) deleteUser(userId);
    throw e;
  }
}
