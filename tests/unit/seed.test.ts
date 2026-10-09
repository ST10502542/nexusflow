import fs from "node:fs";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

// The auth actions read request headers; there is no request in unit tests. `req.xff` lets a test spoof x-forwarded-for.
const req = vi.hoisted(() => ({ xff: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(req.xff ? { "x-forwarded-for": req.xff } : {}),
  cookies: async () => ({ set() {}, get: () => undefined, getAll: () => [], delete() {} }),
}));

import { signIn, signInDemo } from "@/server/actions/auth";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { createWorkspaceWithOwner, findUserByEmail } from "@/server/db/identity";
import { activity, attachment, comment, customer, deal, member, notification, project, session, task, team, user, workspace } from "@/server/db/schema";
import { env } from "@/server/env";
import { todayIn } from "@/server/domain/dates";
import { revenueSummary } from "@/server/domain/metrics";
import { projectHealth } from "@/server/domain/risk";
import { rateLimit, release } from "@/server/rate-limit";
import { DEMO_PASSWORD, isDemoEmail } from "@/server/seed/data";
import { seedDemo } from "@/server/seed/demo";
import { signUpSchema } from "@/server/services/account";
import { acceptInviteSchema } from "@/server/services/invites";
import { storedPath } from "@/server/storage";
import { makeWorkspace } from "../helpers";

const opts = { name: "Acme Digital", slug: "acme-digital", emailDomain: "acme.test" };
const TZ = "America/New_York";
const REDIRECT = { digest: expect.stringContaining("NEXT_REDIRECT") };
const n = (table: typeof task | typeof member | typeof team | typeof customer | typeof deal | typeof activity, wsId: string) =>
  db.select({ n: count() }).from(table).where(eq(table.workspaceId, wsId)).get()!.n;

/** Re-derives health for every project in the workspace, keyed by name. */
function healthByName(workspaceId: string, now: Date) {
  const today = todayIn(TZ, now);
  const tasks = db.select().from(task).where(eq(task.workspaceId, workspaceId)).all();
  return new Map(
    db.select().from(project).where(eq(project.workspaceId, workspaceId)).all().map((p) => {
      const own = tasks.filter((t) => t.projectId === p.id);
      return [p.name, { p, h: projectHealth(p, own, today) }] as const;
    }),
  );
}

describe("seedDemo", () => {
  const now = new Date("2026-10-09T15:00:00Z");
  let wsId: string;
  let other: ReturnType<typeof makeWorkspace>;

  beforeAll(async () => {
    other = makeWorkspace();
    wsId = (await seedDemo({ ...opts, now })).workspaceId;
  }, 60_000);

  it("AC-S2-2: creates the required volume of data", () => {
    expect(n(member, wsId)).toBe(15);
    expect(db.select().from(team).where(eq(team.workspaceId, wsId)).all().map((t) => t.name).sort()).toEqual(["Design", "Development", "Marketing", "Operations"]);
    const projects = db.select().from(project).where(eq(project.workspaceId, wsId)).all();
    expect(projects).toHaveLength(8);
    expect(new Set(projects.map((p) => p.status)).size).toBe(4);
    const tasks = db.select().from(task).where(eq(task.workspaceId, wsId)).all();
    expect(tasks.length).toBeGreaterThanOrEqual(80);
    expect(new Set(tasks.map((t) => t.status)).size).toBe(4);
    expect(new Set(tasks.map((t) => t.priority)).size).toBe(4);
    expect(n(customer, wsId)).toBe(20);
    const deals = db.select().from(deal).where(eq(deal.workspaceId, wsId)).all();
    expect(deals).toHaveLength(40);
    expect(new Set(deals.map((d) => d.stage)).size).toBe(5);
    const commented = new Set(db.select({ id: comment.taskId }).from(comment).where(eq(comment.workspaceId, wsId)).all().map((c) => c.id));
    expect(commented.size).toBeGreaterThanOrEqual(20);
    expect(n(activity, wsId)).toBeGreaterThanOrEqual(30);
    const files = db.select().from(attachment).where(eq(attachment.workspaceId, wsId)).all();
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const f of files) expect(fs.existsSync(storedPath(f.storedName))).toBe(true);
    const olivia = findUserByEmail("owner@acme.test")!;
    const unread = db.select({ n: count() }).from(notification).where(and(eq(notification.recipientId, olivia.id), isNull(notification.readAt))).get()!.n;
    expect(unread).toBeGreaterThanOrEqual(5);
    const roles = db.select({ email: user.email, role: member.role }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(member.workspaceId, wsId)).all();
    for (const r of ["owner", "admin", "manager", "member"]) expect(roles).toContainEqual({ email: `${r}@acme.test`, role: r });
  });

  it("AC-S2-3: the fixed overdue / at-risk scenario holds", () => {
    const h = healthByName(wsId, now);
    const devTeam = db.select().from(team).where(and(eq(team.workspaceId, wsId), eq(team.name, "Development"))).get()!;
    const dev = [...h.values()].filter((x) => x.p.teamId === devTeam.id);
    expect(dev.filter((x) => x.h.overdue).map((x) => x.p.name).sort()).toEqual(["Customer Portal Rebuild", "Mobile App v2"]);
    const gw = h.get("API Gateway Migration")!.h;
    expect(gw).toMatchObject({ overdue: false, atRisk: true, blocked: 0, pctDone: 25 });
    expect(gw.overdueTasks).toBeLessThan(3);
    expect(h.get("Mobile App v2")!.h).toMatchObject({ overdue: true, daysOverdue: 12, pctDone: 40, blocked: 2 });
    expect(h.get("Mobile App v2")!.h.overdueTasks).toBeGreaterThanOrEqual(3);
    expect(h.get("Customer Portal Rebuild")!.h).toMatchObject({ overdue: true, daysOverdue: 4, pctDone: 60, blocked: 1, unassigned: 1 });
    expect(h.get("Data Warehouse")!.p.status).toBe("completed");
    expect(h.get("Design System")!.h.overdue).toBe(true);
    expect(h.get("Office Move")!.h.atRisk).toBe(false);
    expect(h.get("Brand Refresh")!.p.status).toBe("on_hold");
    expect(h.get("Q4 Campaign")!.p.status).toBe("planning");
  });

  it("Maya Chen is the most-loaded Development assignee; done tasks finish within 30 days, on time and late", () => {
    const tasks = db.select().from(task).where(eq(task.workspaceId, wsId)).all();
    const h = healthByName(wsId, now);
    const devIds = new Set(["Mobile App v2", "Customer Portal Rebuild", "API Gateway Migration"].map((name) => h.get(name)!.p.id));
    const load = new Map<string, number>();
    for (const t of tasks) if (devIds.has(t.projectId) && t.status !== "done" && t.assigneeId) load.set(t.assigneeId, (load.get(t.assigneeId) ?? 0) + 1);
    const [top, second] = [...load.entries()].sort((a, b) => b[1] - a[1]);
    expect(top[0]).toBe(findUserByEmail("manager@acme.test")!.id);
    expect(top[1]).toBeGreaterThan(second[1]);
    const done = tasks.filter((t) => t.status === "done");
    expect(done.every((t) => t.completedAt && t.completedAt <= now && t.completedAt.getTime() > now.getTime() - 30 * 864e5)).toBe(true);
    const late = done.filter((t) => t.dueDate && t.dueDate < todayIn(TZ, t.completedAt!));
    expect(late.length).toBeGreaterThan(0);
    expect(late.length).toBeLessThan(done.length);
  });

  it("has 12 months of growing Won revenue including this and last month, and 3 customers new this month", () => {
    const deals = db.select().from(deal).where(eq(deal.workspaceId, wsId)).all();
    const r = revenueSummary(deals, todayIn(TZ, now));
    expect(r.series.every((s) => s.cents > 0)).toBe(true);
    expect(r.thisMonthCents).toBeGreaterThan(r.lastMonthCents);
    expect(r.series[11].cents).toBeGreaterThan(r.series[0].cents * 1.5);
    expect(r.pipelineCents).toBeGreaterThan(0);
    const fresh = db.select().from(customer).where(eq(customer.workspaceId, wsId)).all().filter((c) => todayIn(TZ, c.createdAt).startsWith("2026-10"));
    expect(fresh).toHaveLength(3);
  });

  it("AC-S2-1: re-running resets the demo to the same state and never touches other workspaces", async () => {
    const before = { tasks: n(task, wsId), act: n(activity, wsId), deals: n(deal, wsId) };
    const oldFiles = db.select().from(attachment).where(eq(attachment.workspaceId, wsId)).all().map((a) => a.storedName);
    const again = (await seedDemo({ ...opts, now })).workspaceId;
    expect(again).not.toBe(wsId);
    expect(db.select().from(workspace).where(eq(workspace.slug, "acme-digital")).all()).toHaveLength(1);
    expect(db.select().from(user).where(inArray(user.email, ["owner@acme.test", "member@acme.test"])).all()).toHaveLength(2);
    expect({ tasks: n(task, again), act: n(activity, again), deals: n(deal, again) }).toEqual(before);
    for (const f of oldFiles) expect(fs.existsSync(storedPath(f))).toBe(false);
    expect(db.select().from(workspace).where(eq(workspace.id, other.ctx.workspaceId)).all()).toHaveLength(1);
    expect(db.select().from(user).where(eq(user.id, other.ctx.userId)).all()).toHaveLength(1);
    wsId = again;
  }, 60_000);

  it("keeps the scenario true on other run days, including the 1st of a month", async () => {
    const first = new Date("2026-03-01T05:30:00Z"); // 00:30 on Mar 1 in New York
    expect(todayIn(TZ, first)).toBe("2026-03-01");
    const ws = (await seedDemo({ ...opts, now: first })).workspaceId;
    const h = healthByName(ws, first);
    expect([...h.values()].filter((x) => x.h.overdue).map((x) => x.p.name).sort()).toEqual(["Customer Portal Rebuild", "Design System", "Mobile App v2"]);
    expect(h.get("API Gateway Migration")!.h).toMatchObject({ overdue: false, atRisk: true });
    const deals = db.select().from(deal).where(eq(deal.workspaceId, ws)).all();
    expect(deals.every((d) => d.createdAt <= first)).toBe(true);
    expect(revenueSummary(deals, "2026-03-01").thisMonthCents).toBeGreaterThan(0);
  }, 60_000);

  it("AC-S2-5: demo logins sign in", async () => {
    for (const email of ["admin@acme.test", "manager@acme.test", "member@acme.test"]) {
      await expect(signIn({ email, password: DEMO_PASSWORD })).rejects.toMatchObject(REDIRECT);
    }
    expect(db.select({ n: count() }).from(session).all()[0].n).toBe(3);
  });

  it("signInDemo signs in as the demo owner", async () => {
    await expect(signInDemo({})).rejects.toMatchObject(REDIRECT);
    const owner = findUserByEmail("owner@acme.test")!;
    expect(db.select({ n: count() }).from(session).where(eq(session.userId, owner.id)).get()!.n).toBe(1);
  });
});

describe("sign-in rate limiting", () => {
  it("release refunds a reservation and the window expires", () => {
    const key = "t:failed-only";
    for (let i = 0; i < 20; i++) { rateLimit(key, 3, 60_000); release(key); }
    for (let i = 0; i < 3; i++) rateLimit(key, 3, 60_000);
    expect(() => rateLimit(key, 3, 60_000)).toThrow(/Too many attempts/);
    expect(() => rateLimit(key, 3, 60_000, Date.now() + 61_000)).not.toThrow();
  });

  it("a parallel burst of wrong passwords cannot exceed the cap", async () => {
    await auth.api.signUpEmail({ body: { name: "Burst", email: "burst@example.com", password: "password123" } });
    createWorkspaceWithOwner({ id: crypto.randomUUID(), name: "Burst", slug: "burst-ws", timezone: "UTC" }, findUserByEmail("burst@example.com")!.id);
    const spy = vi.spyOn(auth.api, "signInEmail");
    try {
      const res = await Promise.all(Array.from({ length: 60 }, () => signIn({ email: "burst@example.com", password: "wrong-password" })));
      expect(res.filter((r) => r && !r.ok && r.error.code === "RATE_LIMITED").length).toBe(50); // only the 10-per-(ip,email) cap reached the password check
      expect(spy).toHaveBeenCalledTimes(10);
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  it("successful sign-ins never lock; 10 failures do; demo accounts cannot be locked", async () => {
    await auth.api.signUpEmail({ body: { name: "Rate Test", email: "rate@example.com", password: "password123" } });
    createWorkspaceWithOwner({ id: crypto.randomUUID(), name: "Rate", slug: "rate-ws", timezone: "UTC" }, findUserByEmail("rate@example.com")!.id);
    for (let i = 0; i < 12; i++) await expect(signIn({ email: "rate@example.com", password: "password123" })).rejects.toMatchObject(REDIRECT);
    for (let i = 0; i < 10; i++) expect(await signIn({ email: "rate@example.com", password: "wrong-password" })).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await signIn({ email: "rate@example.com", password: "password123" })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    // the public demo password means a limiter would only create a lockout; demo emails are exempt
    for (let i = 0; i < 12; i++) expect(await signIn({ email: "owner@acme.test", password: "nope-nope" })).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    await expect(signIn({ email: "owner@acme.test", password: DEMO_PASSWORD })).rejects.toMatchObject(REDIRECT);
  }, 60_000);
});

describe("security (SLICE-7 hardening)", () => {
  it("with TRUST_PROXY off (default) a spoofed x-forwarded-for is ignored: the 10-failure cap holds", async () => {
    await auth.api.signUpEmail({ body: { name: "Spoof", email: "spoof@example.com", password: "password123" } });
    createWorkspaceWithOwner({ id: crypto.randomUUID(), name: "Spoof", slug: "spoof-ws", timezone: "UTC" }, findUserByEmail("spoof@example.com")!.id);
    try {
      for (let i = 0; i < 10; i++) {
        req.xff = `10.1.${i}.1`;
        expect(await signIn({ email: "spoof@example.com", password: "wrong-password" })).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
      }
      req.xff = "10.1.99.1";
      expect(await signIn({ email: "spoof@example.com", password: "wrong-password" })).toMatchObject({ error: { code: "RATE_LIMITED" } });
    } finally {
      req.xff = "";
    }
  }, 60_000);

  it("rotating x-forwarded-for does not give unlimited guesses even with TRUST_PROXY on: per-email cap at 50 failures", async () => {
    env.TRUST_PROXY = true;
    await auth.api.signUpEmail({ body: { name: "Xff Test", email: "xff@example.com", password: "password123" } });
    createWorkspaceWithOwner({ id: crypto.randomUUID(), name: "Xff", slug: "xff-ws", timezone: "UTC" }, findUserByEmail("xff@example.com")!.id);
    try {
      for (let i = 0; i < 50; i++) {
        req.xff = `10.0.${i}.1`;
        expect(await signIn({ email: "xff@example.com", password: "wrong-password" })).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
      }
      req.xff = "10.9.9.9";
      expect(await signIn({ email: "xff@example.com", password: "password123" })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    } finally {
      req.xff = "";
      env.TRUST_PROXY = false;
    }
  }, 120_000);

  it("only the seeded demo accounts are exempt, not the whole domain", () => {
    expect(isDemoEmail(" Owner@ACME.test ")).toBe(true);
    expect(isDemoEmail("attacker@acme.test")).toBe(false);
  });

  it("signup and invite acceptance reject the reserved demo domain", () => {
    const base = { name: "X", password: "password123" };
    expect(signUpSchema.safeParse({ ...base, company: "X", email: "someone@ACME.test" }).success).toBe(false);
    expect(acceptInviteSchema.safeParse({ ...base, token: "t", email: "someone@acme.test" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, company: "X", email: "someone@acme.example" }).success).toBe(true);
  });

  it("seed refuses to delete an @emailDomain user who belongs to another workspace", async () => {
    const id = crypto.randomUUID();
    db.insert(user).values({ id, name: "Legacy", email: "legacy@acme.test" }).run();
    createWorkspaceWithOwner({ id: crypto.randomUUID(), name: "Legacy", slug: "legacy-ws", timezone: "UTC" }, id);
    await expect(seedDemo(opts)).rejects.toThrow(/legacy@acme\.test belong to another workspace/);
    expect(findUserByEmail("legacy@acme.test")?.id).toBe(id);
  });
});
