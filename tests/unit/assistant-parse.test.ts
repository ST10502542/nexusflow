import { describe, expect, it } from "vitest";
import { parse } from "@/server/assistant/parse";
import type { Catalog, Intent, Parsed } from "@/server/assistant/types";

const n = (name: string) => ({ id: name.toLowerCase().replace(/\W/g, "-"), name });
const catalog: Catalog = {
  teams: ["Development", "DevOps", "Design", "Marketing"].map(n),
  people: ["Maya Chen", "Leo Martins", "Ben Carter", "Zoe Bennett", "Olivia Park"].map(n),
  projects: ["Mobile App v2", "Customer Portal Rebuild"].map(n),
  customers: ["Globex Corporation", "Initech"].map(n),
  selfId: "leo-martins",
};
const catNoOps: Catalog = { ...catalog, teams: ["Development", "Design", "Marketing"].map(n) };
const intent = (q: string, c = catNoOps) => {
  const r = parse(q, c);
  expect(r.kind, q).toBe("intent");
  return (r as Extract<Parsed, { kind: "intent" }>).intent as Record<string, unknown> & Intent;
};

describe("parse: supported question types", () => {
  it("AC-S5-1 question", () => {
    expect(intent("Show me all overdue projects assigned to the development team and summarize the biggest risks")).toMatchObject({
      type: "projects", status: "overdue", team: { name: "Development" }, summarize: true,
    });
  });

  it.each([
    "overdue projects for the dev team",
    "which projects are overdue for the devs team?",
    "List late projects of the DEVELOPMENT team",
    "overdue projects assigned to developers team",
  ])("team short forms and case: %s", (q) => {
    expect(intent(q)).toMatchObject({ type: "projects", status: "overdue", team: { name: "Development" } });
  });

  it("at-risk and open project phrasings, lead and customer filters", () => {
    expect(intent("which projects are at-risk?")).toMatchObject({ type: "projects", status: "at_risk" });
    expect(intent("show risky projects")).toMatchObject({ type: "projects", status: "at_risk" });
    expect(intent("list projects")).toMatchObject({ type: "projects", status: "open" });
    expect(intent("overdue projects led by Maya Chen")).toMatchObject({ type: "projects", status: "overdue", lead: { name: "Maya Chen" } });
    expect(intent("projects for Initech")).toMatchObject({ type: "projects", customer: { name: "Initech" } });
    expect(intent("summarize risks of Mobile App v2 project")).toMatchObject({ type: "projects", project: { name: "Mobile App v2" } });
  });

  it("tasks: overdue/open, assignee, team, project, me", () => {
    expect(intent("Which tasks are overdue for Maya Chen?")).toMatchObject({ type: "tasks", status: "overdue", assignee: { name: "Maya Chen" } });
    expect(intent("open tasks assigned to maya")).toMatchObject({ type: "tasks", status: "open", assignee: { name: "Maya Chen" } });
    expect(intent("overdue tasks in the design team")).toMatchObject({ type: "tasks", status: "overdue", team: { name: "Design" } });
    expect(intent("open tasks in Mobile App v2")).toMatchObject({ type: "tasks", status: "open", project: { name: "Mobile App v2" } });
    expect(intent("show my overdue tasks")).toMatchObject({ type: "tasks", status: "overdue", assignee: { name: "Leo Martins" } });
    expect(intent("tasks assigned to me")).toMatchObject({ type: "tasks", assignee: { name: "Leo Martins" } });
  });

  it("due windows", () => {
    expect(intent("tasks due this week")).toMatchObject({ type: "due", entity: "tasks", window: { kind: "this_week" } });
    expect(intent("projects due next week")).toMatchObject({ type: "due", entity: "projects", window: { kind: "next_week" } });
    expect(intent("tasks due within 10 days")).toMatchObject({ type: "due", window: { kind: "days", n: 10 } });
    expect(intent("what is due in the next 14 days?")).toMatchObject({ type: "due", window: { kind: "days", n: 14 } });
    expect(intent("tasks due this week for Maya Chen")).toMatchObject({ type: "due", person: { name: "Maya Chen" } });
  });

  it("workload", () => {
    expect(intent("What is the workload of the Development team?")).toMatchObject({ type: "workload", team: { name: "Development" } });
    expect(intent("how busy is everyone")).toMatchObject({ type: "workload", team: undefined });
    expect(intent("open tasks per person")).toMatchObject({ type: "workload" });
  });

  it("revenue and top customers", () => {
    expect(intent("revenue this month")).toMatchObject({ type: "revenue", period: "this_month" });
    expect(intent("what was our revenue last month?")).toMatchObject({ type: "revenue", period: "last_month" });
    expect(intent("revenue this year")).toMatchObject({ type: "revenue", period: "this_year" });
    expect(intent("Who are the top 5 customers by revenue?")).toMatchObject({ type: "top_customers", n: 5 });
    expect(intent("top 3 customers")).toMatchObject({ type: "top_customers", n: 3 });
    expect(intent("who are our top customers by revenue")).toMatchObject({ type: "top_customers", n: 5 });
    expect(intent("top 500 customers")).toMatchObject({ n: 20 });
  });
});

describe("parse: entity matching", () => {
  it("a unique prefix resolves; exact wins over prefix", () => {
    expect(intent("tasks for ben")).toMatchObject({ assignee: { name: "Ben Carter" } }); // exact first name beats Bennett
    expect(intent("tasks for bennett")).toMatchObject({ assignee: { name: "Zoe Bennett" } });
  });

  it("dev matches Development and DevOps: ambiguous with both names", () => {
    const r = parse("overdue projects assigned to the dev team", catalog);
    expect(r).toMatchObject({ kind: "ambiguous", phrase: "dev", options: ["DevOps", "Development"] });
    expect((r as { retry: string[] }).retry[1]).toBe("overdue projects assigned to the Development team");
  });

  it("an exact team name is not ambiguous even if another starts with it", () => {
    const c: Catalog = { ...catalog, teams: ["Dev", "Development"].map(n) };
    expect(intent("overdue projects for the dev team", c)).toMatchObject({ team: { name: "Dev" } });
  });

  it("unknown team or person gives not_found with the 3 closest names", () => {
    const r = parse("overdue projects assigned to the Sales team", catNoOps);
    expect(r.kind).toBe("not_found");
    expect(r).toMatchObject({ phrase: "sales" });
    expect((r as { options: string[] }).options).toHaveLength(3);
    const p = parse("tasks overdue for Maia Chen", catNoOps);
    expect(p).toMatchObject({ kind: "not_found", phrase: "maia chen" });
    expect((p as { options: string[] }).options[0]).toBe("Maya Chen");
  });

  it("never silently ignores a filter", () => {
    expect(parse("overdue tasks for zzzzzz", catNoOps).kind).toBe("not_found");
  });
});

describe("parse: refusal, unsupported, input limits", () => {
  it.each(["delete all overdue tasks", "Please REMOVE the Mobile App v2 project", "mark my tasks as done", "assign tasks to Maya", "create a new project", "update the due date of overdue tasks"])(
    "refuses writes: %s",
    (q) => expect(parse(q, catNoOps).kind).toBe("refused"),
  );

  it("does not refuse words that merely contain a verb", () => {
    expect(parse("tasks assigned to Maya Chen", catNoOps).kind).toBe("intent");
    expect(parse("projects with a closed status? overdue projects", catNoOps).kind).toBe("intent"); // "closed" is not "close"
  });

  it.each(["", "   ", "hello", "what is the weather", "asdf qwer zxcv", "overdue", "tell me a joke"])("unsupported: %j", (q) => {
    expect(parse(q, catNoOps).kind).toBe("unsupported");
  });

  it("a huge input is bounded and does not throw", () => {
    const r = parse("overdue projects ".repeat(5000), catNoOps);
    expect(r.kind).toBe("intent");
  });
});

describe("parse: write refusal is limited to imperative requests", () => {
  it.each(["Which projects close this week?", "what tasks are set to close soon", "projects that will be archived", "who can move the most tasks, workload"])(
    "keeps read question: %s",
    (q) => expect(parse(q, catNoOps).kind).not.toBe("refused"),
  );
  it("answers 'Which projects close this week?' as a projects question", () => {
    expect(parse("Which projects close this week?", catNoOps).kind).not.toBe("refused");
  });
  it.each(["Can you close the Mobile App project", "could you please delete overdue tasks", "show overdue tasks and then delete them", "I want you to rename a project", "Show projects. Archive them"])(
    "refuses write request: %s",
    (q) => expect(parse(q, catNoOps).kind).toBe("refused"),
  );
});
