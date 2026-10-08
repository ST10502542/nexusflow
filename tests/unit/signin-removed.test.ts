import { count, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

// The sign-in action reads request headers; there is no request in unit tests.
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set() {}, get: () => undefined, getAll: () => [], delete() {} }),
}));

import { db } from "@/server/db";
import { session, user } from "@/server/db/schema";
import { signIn } from "@/server/actions/auth";
import { acceptInvite, createInvite } from "@/server/services/invites";
import { removeMember } from "@/server/services/members";
import { makeWorkspace, memberIdOf } from "../helpers";

describe("signIn for a removed member", () => {
  it("is refused with the no-workspace message and leaves no session", async () => {
    const ws = makeWorkspace();
    const token = createInvite(ws.ctx, { role: "member" }).url.replace("/invite/", "");
    const { userId } = await acceptInvite({ token, name: "Gone Soon", email: "gone@example.com", password: "password123" });

    removeMember(ws.ctx, { memberId: memberIdOf(userId) });

    const res = await signIn({ email: "gone@example.com", password: "password123" });
    expect(res).toMatchObject({
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "This account is no longer part of a workspace." },
    });
    expect(db.select({ n: count() }).from(session).where(eq(session.userId, userId)).get()!.n).toBe(0);
    expect(db.select().from(user).where(eq(user.id, userId)).get()).toBeTruthy(); // user row kept (NB-3)
  });
});
