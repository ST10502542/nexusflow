import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ set() {}, get: () => undefined, getAll: () => [], delete() {} }),
}));

import { count, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { activity, deal, member, project, task, team, user } from "@/server/db/schema";
import type { Ctx } from "@/server/context";
import { env } from "@/server/env";
import { SUGGESTED_PROMPTS } from "@/server/assistant/prompts";
import { todayIn } from "@/server/domain/dates";
import { projectHealth } from "@/server/domain/risk";
import { seedDemo } from "@/server/seed/demo";
import { getDashboard } from "@/server/services/dashboard";
import { ask } from "@/server/services/assistant";

const TZ = "America/New_York";
const now = new Date("2026-10-09T15:00:00Z");
const today = todayIn(TZ, now);
const Q1 = SUGGESTED_PROMPTS[0];

let acme: Ctx;
let globex: Ctx;
const ctxFor = (workspaceId: string, email: string, role: Ctx["role"]): Ctx => {
  const u = db.select({ id: user.id, name: user.name }).from(user).where(eq(user.email, email)).get()!;
  return { userId: u.id, userName: u.name, workspaceId, workspaceName: "W", role, timezone: TZ };
};

beforeAll(async () => {
  const a = await seedDemo({ name: "Acme Assist", slug: "acme-assist", emailDomain: "assist-a.test", timezone: TZ, now });
  const g = await seedDemo({ name: "Globex Assist", slug: "globex-assist", emailDomain: "assist-b.test", timezone: TZ, now });
  acme = ctxFor(a.workspaceId, "member@assist-a.test", "member"); // AC-S5-10: everything below runs as a plain member
  globex = ctxFor(g.workspaceId, "owner@assist-b.test", "owner");
}, 120_000);

afterEach(() => {
  vi.unstubAllGlobals();
  env.ASSISTANT_LLM = "off";
  env.OLLAMA_MODEL = "";
});

const rawProjects = (ws: string) => db.select().from(project).where(eq(project.workspaceId, ws)).all();
const rawTasks = (ws: string) => db.select().from(task).where(eq(task.workspaceId, ws)).all();

describe("AC-S5-1: the headline question on the seeded demo", () => {
  it("returns exactly the overdue Development projects, ranked, linked, cited and labeled", async () => {
    const a = await ask(acme, Q1, now);
    const tasks = rawTasks(acme.workspaceId);
    const devTeam = rawProjects(acme.workspaceId).find((p) => p.name === "Mobile App v2")!.teamId;
    const expected = rawProjects(acme.workspaceId).filter((p) => p.teamId === devTeam && projectHealth(p, tasks.filter((t) => t.projectId === p.id), today).overdue);

    expect(a.label).toBe("Rule-based");
    expect(a.kind).toBe("result");
    expect(a.interpretation).toBe("Filter: projects, team = Development, overdue");
    expect(a.filters).toEqual(["projects", "team = Development", "overdue"]);
    expect(a.items!.map((i) => i.title).sort()).toEqual(["Customer Portal Rebuild", "Mobile App v2"]);
    expect(a.items!.map((i) => i.id).sort()).toEqual(expected.map((p) => p.id).sort());
    for (const i of a.items!) expect(i.href).toBe(`/projects/${i.id}`);

    // ranked by severity: Mobile App v2 (12 days, 2 blocked, 3+ overdue tasks) first
    expect(a.summary).toHaveLength(2);
    expect(a.summary![0]).toMatch(/^1\. Mobile App v2: 12 days overdue, \d+% done, 2 blocked tasks, \d+ overdue tasks?(, \d+ unassigned tasks?)?\. Most loaded: Maya Chen \(\d+ open tasks\)\.$/);
    expect(a.summary![1]).toMatch(/^2\. Customer Portal Rebuild: 4 days overdue, \d+% done, 1 blocked task, \d+ overdue tasks?, 1 unassigned task\./);
    // not overdue / other team / completed projects never appear
    expect(a.items!.map((i) => i.title).join("|")).not.toMatch(/Design System|API Gateway|Data Warehouse/);
  });

  it("the summary numbers equal the dashboard rule", async () => {
    const a = await ask(acme, Q1, now);
    const rows = getDashboard(acme, now).projects.atRisk.filter((p) => a.items!.some((i) => i.id === p.id));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const line = a.summary!.find((l) => l.includes(`${row.name}:`))!;
      expect(line).toContain(`${row.daysOverdue} days overdue`);
      expect(line).toContain(`${row.pctDone}% done`);
      expect(line).toContain(`${row.blocked} blocked task`);
    }
  });

  it("phrasing variants give the same projects", async () => {
    const base = (await ask(acme, Q1, now)).items!.map((i) => i.id);
    for (const q of ["overdue projects for the dev team", "Which projects are late for the DEVS team?"]) {
      expect((await ask(acme, q, now)).items!.map((i) => i.id)).toEqual(base);
    }
  });
});

describe("the other question types on the demo", () => {
  it("at-risk projects match the dashboard at-risk list", async () => {
    const a = await ask(acme, "which projects are at risk?", now);
    expect(a.items!.map((i) => i.id)).toEqual(getDashboard(acme, now).projects.atRisk.map((p) => p.id));
    expect(a.summary!.length).toBe(a.items!.length);
  });

  it("overdue tasks for a person", async () => {
    const a = await ask(acme, "Which tasks are overdue for Maya Chen?", now);
    const maya = db.select().from(user).where(eq(user.email, "manager@assist-a.test")).get()!;
    const expected = rawTasks(acme.workspaceId).filter((t) => t.assigneeId === maya.id && t.dueDate && t.dueDate < today && t.status !== "done");
    expect(expected.length).toBeGreaterThan(0);
    expect(a.interpretation).toBe("Filter: tasks, assignee = Maya Chen, overdue");
    expect(a.items!.length).toBe(Math.min(expected.length, 25));
    expect(a.items![0].href).toMatch(/^\/tasks\//);
    expect(a.summary).toBeUndefined();
  });

  it("tasks due within N days exclude done and overdue tasks; projects due this week", async () => {
    const a = await ask(acme, "tasks due within 10 days", now);
    const expected = rawTasks(acme.workspaceId).filter((t) => t.status !== "done" && t.dueDate && t.dueDate >= today && t.dueDate <= "2026-10-19");
    expect(a.items!.length).toBe(Math.min(expected.length, 25));
    const w = await ask(acme, "projects due within 7 days", now); // API Gateway Migration is due in 5 days
    expect(w.items!.map((i) => i.title)).toContain("API Gateway Migration");
  });

  it("workload of the Development team lists its members with open task counts", async () => {
    const a = await ask(acme, "What is the workload of the Development team?", now);
    expect(a.interpretation).toBe("Filter: workload, team = Development");
    expect(a.table!.columns).toEqual(["Person", "Open tasks", "Overdue"]);
    expect(a.table!.rows[0][0]).toBe("Maya Chen"); // the most loaded Development assignee
    expect(a.table!.rows.map((r) => r[0])).not.toContain("Olivia Park");
    expect((await ask(acme, "workload", now)).table!.rows).toHaveLength(15);
  });

  it("revenue and top customers equal the dashboard", async () => {
    const dash = getDashboard(acme, now);
    const money = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: c >= 100_000 ? 0 : 2, maximumFractionDigits: c >= 100_000 ? 0 : 2 }).format(c / 100);
    const m = await ask(acme, "revenue this month", now);
    expect(m.table!.rows[0]).toEqual(["This month", money(dash.revenue.thisMonthCents)]);
    expect((await ask(acme, "revenue last month", now)).table!.rows[0][1]).toBe(money(dash.revenue.lastMonthCents));
    expect((await ask(acme, "revenue this year", now)).table!.rows[0][0]).toBe("This year");
    const top = await ask(acme, SUGGESTED_PROMPTS[3], now);
    expect(top.table!.rows.map((r) => r[0])).toEqual(dash.customers.top.map((c) => c.name));
    expect((await ask(acme, "top 3 customers", now)).table!.rows).toHaveLength(3);
  });
});

describe("zero results, ambiguity, unknown names, unsupported (AC-S5-5/6/7)", () => {
  it("says so plainly and invents no risks", async () => {
    const a = await ask(acme, "overdue projects for the marketing team", now);
    expect(a.kind).toBe("empty");
    expect(a.message).toBe("No overdue Marketing projects. Nice.");
    expect(a.summary).toBeUndefined();
    expect(a.items).toBeUndefined();
    expect(a.interpretation).toBe("Filter: projects, team = Marketing, overdue");
  });

  it("an unknown team returns not_found with closest matches and runnable retries", async () => {
    const a = await ask(acme, "overdue projects for the Sales team", now);
    expect(a.kind).toBe("not_found");
    expect(a.message).toMatch(/^I couldn't find a team or person named "sales"\. Closest matches: .+/);
    expect(a.suggestions).toHaveLength(3);
    expect(a.items).toBeUndefined();
    expect(["result", "empty"]).toContain((await ask(acme, a.retry![0], now)).kind);
  });

  it("an ambiguous name lists the options and offers runnable retries", async () => {
    db.insert(team).values({ workspaceId: globex.workspaceId, name: "DevOps", nameKey: "devops" }).run();
    const a = await ask(globex, "overdue projects assigned to the dev team", now);
    expect(a.kind).toBe("ambiguous");
    expect(a.suggestions).toEqual(["DevOps", "Development"]);
    expect(a.message).toContain("DevOps, Development");
    expect((await ask(globex, a.retry![1], now)).interpretation).toBe("Filter: projects, team = Development, overdue");
    // the other workspace has no DevOps team, so "dev" is unambiguous there
    expect((await ask(acme, "overdue projects assigned to the dev team", now)).kind).toBe("result");
  });

  it("unsupported gives the 4 suggested prompts, no error", async () => {
    const a = await ask(acme, "what's the weather like", now);
    expect(a.kind).toBe("unsupported");
    expect(a.message).toBe("I can't answer that yet. Try one of these:");
    expect(a.suggestions).toEqual([...SUGGESTED_PROMPTS]);
  });

  it("rejects empty and over-long questions", async () => {
    await expect(ask(acme, "   ", now)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(ask(acme, "x".repeat(501), now)).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("read-only and isolated (AC-S5-8)", () => {
  const rows = () => ({
    projects: db.select({ n: count() }).from(project).get()!.n,
    tasks: db.select({ n: count() }).from(task).get()!.n,
    deals: db.select({ n: count() }).from(deal).get()!.n,
    members: db.select({ n: count() }).from(member).get()!.n,
    activity: db.select({ n: count() }).from(activity).get()!.n,
    status: db.select({ s: task.status }).from(task).all().map((t) => t.s).join(),
  });

  it("refuses writes and changes nothing", async () => {
    const before = rows();
    for (const q of ["delete all overdue tasks", "mark all my tasks as done", "create a project called X", "assign everything to Maya Chen"]) {
      expect(await ask(acme, q, now)).toEqual({ label: "Rule-based", kind: "refused", message: "I can only read your workspace data. I can't create, change or delete anything." });
    }
    for (const q of [Q1, ...SUGGESTED_PROMPTS]) await ask(acme, q, now);
    expect(rows()).toEqual(before);
  });

  it("answers contain only the asker's workspace (two seeded workspaces share names)", async () => {
    const mine = new Set([...rawProjects(acme.workspaceId).map((p) => p.id), ...rawTasks(acme.workspaceId).map((t) => t.id)]);
    const theirs = new Set([...rawProjects(globex.workspaceId).map((p) => p.id), ...rawTasks(globex.workspaceId).map((t) => t.id)]);
    for (const q of [Q1, "which projects are at risk?", "tasks due within 30 days", "open tasks", "list projects", "tasks overdue for Maya Chen"]) {
      const a = await ask(acme, q, now);
      expect(a.items!.length, q).toBeGreaterThan(0);
      for (const i of a.items!) {
        expect(mine.has(i.id), q).toBe(true);
        expect(theirs.has(i.id), q).toBe(false);
      }
      for (const i of (await ask(globex, q, now)).items!) expect(theirs.has(i.id), q).toBe(true);
    }
    expect((await ask(acme, "workload", now)).table!.rows).toHaveLength(15);
    expect((await ask(acme, "revenue this year", now)).table!.rows).toEqual((await ask(acme, "revenue this year", now)).table!.rows);
  });
});

describe("optional local Ollama (AC-S5-2/3)", () => {
  const enable = () => {
    env.ASSISTANT_LLM = "auto";
    env.OLLAMA_MODEL = "llama3";
  };

  it("never calls fetch when off or when no model is configured", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await ask(acme, Q1, now);
    env.ASSISTANT_LLM = "auto"; // auto but no model: not configured, no probe
    await ask(acme, Q1, now);
    expect(f).not.toHaveBeenCalled();
  });

  it("success rewords the summary only: label Local AI, identical items", async () => {
    const base = await ask(acme, Q1, now);
    enable();
    const f = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({ response: "  Two Development projects are late.\u0007<b>x</b> " }));
    vi.stubGlobal("fetch", f);
    const a = await ask(acme, Q1, now);
    expect(f).toHaveBeenCalledOnce();
    expect(String(f.mock.calls[0][0])).toBe("http://localhost:11434/api/generate");
    expect(a.label).toBe("Local AI");
    expect(a.items).toEqual(base.items);
    expect(a.interpretation).toBe(base.interpretation);
    expect(a.summary).toEqual(["Two Development projects are late.bx/b"]); // control chars and angle brackets stripped
  });

  it.each([
    ["http error", () => new Response("boom", { status: 500 })],
    ["bad json", () => new Response("not json")],
    ["wrong shape", () => Response.json({ response: 42 })],
    ["empty text", () => Response.json({ response: "   " })],
  ])("%s falls back silently to Rule-based", async (_n, make) => {
    const base = await ask(acme, Q1, now);
    enable();
    vi.stubGlobal("fetch", async () => make());
    expect(await ask(acme, Q1, now)).toEqual(base);
  });

  it("a network error or timeout falls back silently", async () => {
    const base = await ask(acme, Q1, now);
    enable();
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("The operation timed out", "TimeoutError");
    });
    expect(await ask(acme, Q1, now)).toEqual(base);
  });

  it("is not used for empty/refused/unsupported answers or lists without a summary", async () => {
    enable();
    const f = vi.fn(async () => Response.json({ response: "x" }));
    vi.stubGlobal("fetch", f);
    for (const q of ["overdue projects for the marketing team", "delete everything", "hello there", "workload"]) await ask(acme, q, now);
    expect(f).not.toHaveBeenCalled();
  });
});
