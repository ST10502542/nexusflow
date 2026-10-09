import { count } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { db } from "@/server/db";
import { user } from "@/server/db/schema";
import { rateLimit } from "@/server/rate-limit";
import { signUpSchema } from "@/server/services/account";
import { list as listActivity } from "@/server/services/activity";
import { createInvite, getInviteState } from "@/server/services/invites";
import { changeRole, removeMember } from "@/server/services/members";
import { addMember, makeWorkspace, memberIdOf } from "../helpers";

describe("rateLimit", () => {
  it("allows max hits per window, then throws RATE_LIMITED, then resets", () => {
    const key = `t:${crypto.randomUUID()}`;
    for (let i = 0; i < 3; i++) rateLimit(key, 3, 1000, 0);
    expect(() => rateLimit(key, 3, 1000, 10)).toThrow(expect.objectContaining({ code: "RATE_LIMITED" }));
    expect(() => rateLimit(key, 3, 1000, 1000)).not.toThrow();
  });

  it("keeps keys independent", () => {
    const a = `a:${crypto.randomUUID()}`;
    rateLimit(a, 1, 1000, 0);
    expect(() => rateLimit(a, 1, 1000, 1)).toThrow();
    expect(() => rateLimit(`b:${crypto.randomUUID()}`, 1, 1000, 1)).not.toThrow();
  });
});

describe("/api/auth route", () => {
  it("refuses raw HTTP sign-up and creates no user", async () => {
    const before = db.select({ n: count() }).from(user).get()!.n;
    const res = await POST(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ name: "X", email: "orphan@example.com", password: "password123" }),
      }),
    );
    expect(res.status).toBe(404);
    expect(db.select({ n: count() }).from(user).get()!.n).toBe(before);
  });

  const post = (path: string, body: object) =>
    POST(
      new Request(`http://localhost:3000/api/auth/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify(body),
      }),
    );

  it("refuses raw sign-in (would bypass the signIn action's failure limiter) and raw change-password (demo takeover)", async () => {
    expect((await post("sign-in/email", { email: "nobody@example.com", password: "password123" })).status).toBe(404);
    expect((await post("change-password", { currentPassword: "demo1234", newPassword: "hijacked-1" })).status).toBe(404);
  });

  it("serves only the allowlisted endpoints (sign-out, get-session)", async () => {
    expect((await post("sign-out", {})).status).toBe(200);
    expect((await GET(new Request("http://localhost:3000/api/auth/get-session"))).status).toBe(200);
  });

  it("404s everything else, including update-user, delete-user and unknown paths", async () => {
    for (const p of ["update-user", "delete-user", "change-email", "forget-password", "reset-password", "nope"]) {
      expect((await post(p, { name: "x".repeat(10_000) })).status).toBe(404);
    }
    expect((await GET(new Request("http://localhost:3000/api/auth/list-sessions"))).status).toBe(404);
  });
});

it("signup rejects passwords over 128 chars with a field error", () => {
  const r = signUpSchema.safeParse({ name: "A", email: "a@b.co", password: "x".repeat(129), company: "C" });
  expect(r.success).toBe(false);
});

describe("stockpiled invite links", () => {
  const token = (url: string) => url.split("/").pop()!;

  it("removing an admin revokes the invites they created, others stay valid", () => {
    const ws = makeWorkspace();
    const admin = addMember(ws, "admin");
    const theirs = token(createInvite(admin.ctx, { role: "manager" }).url);
    const owners = token(createInvite(ws.ctx, { role: "member" }).url);
    removeMember(ws.ctx, { memberId: memberIdOf(admin.ctx.userId) });
    expect(getInviteState(theirs).state).toBe("invalid");
    expect(getInviteState(owners).state).toBe("valid");
  });

  it("demoting an admin revokes their invites; admin to admin-level change keeps them", () => {
    const ws = makeWorkspace();
    const admin = addMember(ws, "admin");
    const link = token(createInvite(admin.ctx, { role: "member" }).url);
    changeRole(ws.ctx, { memberId: memberIdOf(admin.ctx.userId), role: "admin" });
    expect(getInviteState(link).state).toBe("valid");
    changeRole(ws.ctx, { memberId: memberIdOf(admin.ctx.userId), role: "member" });
    expect(getInviteState(link).state).toBe("invalid");
  });
});

describe("activity paging input", () => {
  it("clamps huge and NaN pages instead of crashing SQLite", () => {
    const { ctx } = makeWorkspace();
    expect(listActivity(ctx, { page: Infinity }).items).toEqual([]);
    expect(listActivity(ctx, { page: 1e300 }).page).toBe(100_000);
    expect(listActivity(ctx, { page: NaN }).page).toBe(1);
  });
});
