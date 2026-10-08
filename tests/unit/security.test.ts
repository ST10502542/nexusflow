import { count } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import { db } from "@/server/db";
import { user } from "@/server/db/schema";
import { rateLimit } from "@/server/rate-limit";
import { signUpSchema } from "@/server/services/account";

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

  it("still serves other auth endpoints", async () => {
    const res = await POST(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "nobody@example.com", password: "password123" }),
      }),
    );
    expect(res.status).toBe(401);
  });
});

it("signup rejects passwords over 128 chars with a field error", () => {
  const r = signUpSchema.safeParse({ name: "A", email: "a@b.co", password: "x".repeat(129), company: "C" });
  expect(r.success).toBe(false);
});
