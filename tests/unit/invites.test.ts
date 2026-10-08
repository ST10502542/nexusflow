import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, invite, member, user } from "@/server/db/schema";
import { acceptInvite, createInvite, getInviteState, listPending, revokeInvite } from "@/server/services/invites";
import { makeWorkspace } from "../helpers";

const tokenOf = (url: string) => url.replace("/invite/", "");
const join = (token: string, email: string, now?: Date) =>
  acceptInvite({ token, name: "New Person", email, password: "password123" }, now);
const mk = (ctx: Parameters<typeof createInvite>[0], now?: Date) => {
  const known = new Set(listPending(ctx, now).map((i) => i.id));
  const { url } = createInvite(ctx, { role: "member" }, now);
  return { token: tokenOf(url), id: listPending(ctx, now).find((i) => !known.has(i.id))!.id };
};
const users = () => db.select({ n: count() }).from(user).get()!.n;

describe("invites", () => {
  it("create returns a url and stores only the hash", () => {
    const { ctx } = makeWorkspace();
    const { url } = createInvite(ctx, { role: "manager" });
    const token = tokenOf(url);
    const rows = db.select().from(invite).where(eq(invite.workspaceId, ctx.workspaceId)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(token);
    expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(getInviteState(token)).toMatchObject({ state: "valid", role: "manager" });
  });

  it("accept joins with the invited role and logs member.joined", async () => {
    const { ctx } = makeWorkspace();
    const token = tokenOf(createInvite(ctx, { role: "manager" }).url);
    const { userId } = await join(token, "joiner@example.com");
    expect(db.select().from(member).where(eq(member.userId, userId)).get()).toMatchObject({
      role: "manager",
      workspaceId: ctx.workspaceId,
    });
    const log = db.select().from(activity).where(eq(activity.workspaceId, ctx.workspaceId)).all();
    expect(log).toMatchObject([{ action: "member.joined", itemType: "member", actorName: "New Person", itemName: "New Person" }]);
    expect(listPending(ctx)).toHaveLength(0);
  });

  it("expired, used and revoked invites are rejected and create no user", async () => {
    const { ctx } = makeWorkspace();
    const now = new Date();
    const expired = mk(ctx, now);
    const used = mk(ctx);
    const revoked = mk(ctx);
    await join(used.token, "first@example.com");
    revokeInvite(ctx, { inviteId: revoked.id });
    const before = users();
    const eightDays = new Date(now.getTime() + 8 * 86_400_000);
    for (const [token, at] of [[expired.token, eightDays], [used.token, undefined], [revoked.token, undefined]] as const) {
      await expect(join(token, `x${users()}@example.com`, at)).rejects.toMatchObject({
        code: "CONFLICT",
        message: "This invite is no longer valid",
      });
    }
    expect(users()).toBe(before);
    expect(getInviteState(expired.token, eightDays).state).toBe("invalid");
    expect(getInviteState(revoked.token).state).toBe("invalid");
  });

  it("an existing email gets 'already has an account' and the invite stays usable", async () => {
    const { ctx } = makeWorkspace();
    await join(mk(ctx).token, "taken@example.com");
    const second = tokenOf(createInvite(ctx, { role: "member" }).url);
    await expect(join(second, "taken@example.com")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "This email already has an account",
    });
    expect(getInviteState(second).state).toBe("valid");
    await expect(join(second, "fresh@example.com")).resolves.toBeTruthy();
  });

  it("concurrent double accept leaves exactly one member", async () => {
    const { ctx } = makeWorkspace();
    const token = tokenOf(createInvite(ctx, { role: "member" }).url);
    const before = db.select({ n: count() }).from(member).where(eq(member.workspaceId, ctx.workspaceId)).get()!.n;
    const results = await Promise.allSettled([join(token, "p@example.com"), join(token, "q@example.com")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const after = db.select({ n: count() }).from(member).where(eq(member.workspaceId, ctx.workspaceId)).get()!.n;
    expect(after - before).toBe(1);
  });

  it("weak password is a validation error and does not consume the invite", async () => {
    const { ctx } = makeWorkspace();
    const token = tokenOf(createInvite(ctx, { role: "member" }).url);
    await expect(acceptInvite({ token, name: "A", email: "w@example.com", password: "short" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(getInviteState(token).state).toBe("valid");
  });
});
