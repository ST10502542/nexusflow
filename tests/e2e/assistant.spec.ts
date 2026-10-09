import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36);
const FLAGSHIP = "Show me all overdue projects assigned to the development team and summarize the biggest risks";
const SUGGESTED = [
  FLAGSHIP,
  "Which tasks are overdue for Maya Chen?",
  "What is the workload of the Development team?",
  "Who are the top 5 customers by revenue?",
];

async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/dashboard/);
}
const owner = (page: Page) => signInAs(page, "owner@acme.test");

async function ask(page: Page, q: string) {
  const before = await page.locator('section[aria-label="Assistant answer"]').count();
  await page.getByLabel("Ask the assistant").fill(q);
  await page.getByLabel("Ask the assistant").press("Enter");
  await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(before + 1);
  return page.locator('section[aria-label="Assistant answer"]').last();
}

async function freshWorkspace(page: Page, tag: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asa Assistant");
  await page.getByLabel("Company").fill(`Asst ${tag} ${run}`);
  await page.getByLabel("Work email").fill(`s9-${tag}-${run}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function createTeams(page: Page, names: string[]) {
  await page.goto("/team");
  await page.getByRole("tab", { name: "Teams" }).click();
  for (const n of names) {
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Team name").fill(n);
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: n, exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
}

const dashKpi = async (page: Page, label: string) => {
  await page.goto("/dashboard");
  return page.getByText(label, { exact: true }).locator("xpath=following-sibling::p[1]").innerText();
};

test.describe("SLICE-9 assistant", () => {
  test("AC-S5-9 panel shows the 4 suggested prompts (incl. flagship); clicking one runs it", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    const chips = page.getByRole("group", { name: "Suggested questions" }).getByRole("button");
    await expect(chips).toHaveCount(4);
    for (const s of SUGGESTED) await expect(chips.filter({ hasText: s })).toHaveCount(1);
    await chips.filter({ hasText: "top 5 customers" }).click();
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(1);
  });

  test("AC-S5-1/S5-2 flagship: exact Development overdue projects, links, ranked risk summary, interpretation, Rule-based", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    await page.getByRole("button", { name: FLAGSHIP }).click();
    const a = page.locator('section[aria-label="Assistant answer"]');
    await expect(a).toBeVisible();
    await expect(a.getByText("Rule-based", { exact: true })).toBeVisible();
    await expect(a.getByText("Local AI")).toHaveCount(0);

    // (c) interpretation: projects / team = Development / overdue
    await expect(a.getByText("projects", { exact: true })).toBeVisible();
    await expect(a.getByText("team = Development", { exact: true })).toBeVisible();
    await expect(a.getByText("overdue", { exact: true })).toBeVisible();

    // (a) exactly the overdue Development projects, linked
    const links = a.locator('ul a[href^="/projects/"]');
    await expect(links).toHaveCount(2);
    const names = (await links.allInnerTexts()).sort();
    expect(names).toEqual(["Customer Portal Rebuild", "Mobile App v2"]);
    const href = await links.filter({ hasText: "Mobile App v2" }).getAttribute("href");
    expect(href).toMatch(/^\/projects\/[\w-]+$/);

    // (b) ranked risk summary with all the facts
    await expect(a.getByText("Biggest risks")).toBeVisible();
    const lines = await a.locator("h3:has-text('Biggest risks') ~ p").allInnerTexts();
    expect(lines).toHaveLength(2);
    lines.forEach((l, i) => expect(l.startsWith(`${i + 1}. `)).toBe(true));
    const mobile = lines.find((l) => l.includes("Mobile App v2"))!;
    expect(mobile.replace(/^\d+\. /, "")).toBe("Mobile App v2: 12 days overdue, 40% done, 2 blocked tasks, 4 overdue tasks, 1 unassigned task. Most loaded: Maya Chen (5 open tasks).");
    for (const l of lines) {
      expect(l).toMatch(/\d+ days? overdue/);
      expect(l).toMatch(/\d+% done/);
      expect(l).toMatch(/Most loaded: .+ \(\d+ open tasks?\)/);
    }

    // link navigates to the project page
    await links.filter({ hasText: "Mobile App v2" }).click();
    await expect(page).toHaveURL(/\/projects\/[\w-]+/);
    await expect(page.getByRole("heading", { name: "Mobile App v2" }).first()).toBeVisible();
  });

  test("AC-S5-4 other question types: tasks, workload, due window, revenue, top customers", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");

    let a = await ask(page, "Which tasks are overdue for Maya Chen?");
    await expect(a.locator('ul a[href^="/tasks/"]').first()).toBeVisible();
    await expect(a).toContainText(/Maya Chen/);

    a = await ask(page, "What is the workload of the Development team?");
    await expect(a.getByRole("columnheader")).toHaveText(["Person", "Open tasks", "Overdue"]);
    await expect(a.getByRole("cell", { name: "Maya Chen" })).toBeVisible();
    await expect(a.getByRole("cell", { name: "Olivia Park" })).toHaveCount(0);

    a = await ask(page, "What tasks are due this week?");
    await expect(a.getByText("Rule-based")).toBeVisible();
    await expect(a.getByText(/can't answer/i)).toHaveCount(0);

    a = await ask(page, "Which projects are due within 30 days?");
    await expect(a.getByText(/can't answer/i)).toHaveCount(0);

    a = await ask(page, "What is the revenue last month?");
    await expect(a.getByRole("columnheader")).toHaveText(["Period", "Won revenue"]);
    await expect(a.getByRole("cell", { name: "Last month" })).toBeVisible();

    a = await ask(page, "Show the top 3 customers");
    await expect(a.getByRole("columnheader")).toHaveText(["Customer", "Won revenue"]);
    await expect(a.getByRole("row")).toHaveCount(4); // header + 3
  });

  test("AC-S5-4/S6 answers agree with dashboard: overdue tasks, revenue, top customers", async ({ page }) => {
    await owner(page);
    const overdue = Number(await dashKpi(page, "Overdue tasks"));
    const revenue = await dashKpi(page, "Revenue this month");
    const topNames = await page.locator('section[aria-label="Customers"] ol li').allInnerTexts();
    expect(topNames).toHaveLength(5);

    await page.goto("/assistant");
    let a = await ask(page, "Which tasks are overdue?");
    const shown = await a.locator('ul a[href^="/tasks/"]').count();
    const m = (await a.innerText()).match(/Showing the first \d+ of (\d+)/);
    expect(m ? Number(m[1]) : shown).toBe(overdue);

    a = await ask(page, "What is the revenue this month?");
    const amt = (await a.getByRole("row").nth(1).innerText()).match(/\$[\d,]+(\.\d+)?/)![0];
    expect(amt.replace(/\.00$/, "")).toBe(revenue.replace(/\.00$/, ""));

    a = await ask(page, "Who are the top 5 customers by revenue?");
    const rows = await a.locator("tbody tr").allInnerTexts();
    expect(rows).toHaveLength(5);
    rows.forEach((r, i) => expect(topNames[i]).toContain(r.split(/\t|\n/)[0].trim()));
  });

  test("AC-S5-5 short forms and case: 'dev', 'DEVS' resolve to Development", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    for (const q of ["show overdue projects for the dev team", "SHOW OVERDUE PROJECTS FOR THE DEVS TEAM"]) {
      const a = await ask(page, q);
      await expect(a.getByText("team = Development", { exact: true })).toBeVisible();
      await expect(a.locator('ul a[href^="/projects/"]')).toHaveCount(2);
    }
  });

  test("AC-S5-5 unknown team or person: not found with closest matches, never silently ignored; chips retry", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    const a = await ask(page, "Show me overdue projects for the sales team");
    await expect(a).toContainText(`I couldn't find a team or person named "sales"`);
    await expect(a).toContainText("Closest matches:");
    await expect(a.locator('ul a[href^="/projects/"]')).toHaveCount(0);
    const chips = a.getByRole("group", { name: "Suggestions" }).getByRole("button");
    await expect(chips).toHaveCount(3);
    const label = await chips.first().innerText();
    await chips.first().click();
    const b = page.locator('section[aria-label="Assistant answer"]').last();
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(2);
    await expect(b).not.toContainText("I couldn't find a team or person");
    await expect(b.getByText(/team = |lead = |assignee = /).first().or(b.getByText(label).first())).toBeVisible();

    const p = await ask(page, "Which tasks are overdue for Zaphod Beeblebrox?");
    await expect(p).toContainText("I couldn't find a team or person named");
  });

  test("AC-S5-5 ambiguity ('dev' = Development + DevOps) asks to pick; chip runs retry; AC-S5-7 empty team says so plainly", async ({ page }) => {
    await freshWorkspace(page, "amb");
    await createTeams(page, ["Development", "DevOps", "Platform"]);
    await page.goto("/assistant");

    const a = await ask(page, "Show me overdue projects for the dev team");
    await expect(a).toContainText(`"dev" matches more than one name`);
    await expect(a).toContainText("Which one did you mean?");
    const chips = a.getByRole("group", { name: "Suggestions" }).getByRole("button");
    await expect(chips).toHaveCount(2);
    await expect(chips.filter({ hasText: "DevOps" })).toHaveCount(1);
    await expect(a.locator('ul a[href^="/projects/"]')).toHaveCount(0);

    await chips.filter({ hasText: /^Development$/ }).click();
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(2);
    const b = page.locator('section[aria-label="Assistant answer"]').last();
    await expect(b).toContainText("No overdue Development projects. Nice.");
    await expect(b.getByText("Biggest risks")).toHaveCount(0);

    // exact name wins, existing team without projects -> zero-results message, not "team not found"
    const c = await ask(page, "Show me overdue projects for the platform team");
    await expect(c).toContainText("No overdue Platform projects. Nice.");
    await expect(c).not.toContainText("couldn't find");
  });

  test("AC-S5-6 unsupported question: friendly message, 4 clickable examples, no error", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    const a = await ask(page, "What is the meaning of life?");
    await expect(a).toContainText("I can't answer that yet");
    const chips = a.getByRole("group", { name: "Suggestions" }).getByRole("button");
    await expect(chips).toHaveCount(4);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    await chips.filter({ hasText: "workload of the Development team" }).click();
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(2);
    await expect(page.locator('section[aria-label="Assistant answer"]').last().getByRole("columnheader").first()).toHaveText("Person");
  });

  test("AC-S5-8 write requests are refused and no data changes", async ({ page }) => {
    await owner(page);
    const before = {
      overdue: await dashKpi(page, "Overdue tasks"),
      open: await dashKpi(page, "Open tasks"),
    };
    await page.goto("/assistant");
    for (const q of ["delete all overdue tasks", "Create a project called Evil", "mark all tasks as done", "assign every task to Maya Chen"]) {
      const a = await ask(page, q);
      await expect(a).toContainText("I can only read your workspace data. I can't create, change or delete anything.");
      await expect(a.locator("a")).toHaveCount(0);
    }
    expect(await dashKpi(page, "Overdue tasks")).toBe(before.overdue);
    expect(await dashKpi(page, "Open tasks")).toBe(before.open);
    await page.goto("/projects");
    await expect(page.getByText("Evil")).toHaveCount(0);
    await expect(page.getByText("Mobile App v2").first()).toBeVisible();
  });

  test("AC-S5-8 isolation: another workspace never sees Acme data; empty workspace answers plainly", async ({ page }) => {
    await freshWorkspace(page, "iso");
    await page.goto("/assistant");
    const sees = async (q: string) => (await (await ask(page, q)).innerText());
    const f = await sees(FLAGSHIP);
    expect(f).not.toMatch(/Mobile App v2|Customer Portal|Maya Chen/);
    expect(f).toContain("I couldn't find a team or person named");
    const t = await sees("Which tasks are overdue?");
    expect(t).not.toMatch(/Mobile App v2|Maya Chen|Fix offline/);
    expect(t).toMatch(/No overdue/i);
    const c = await sees("Who are the top 5 customers by revenue?");
    expect(c).not.toMatch(/Northwind|Bluebird|Evergreen|Kestrel/);
    const p = await sees("Which tasks are overdue for Maya Chen?");
    expect(p).toContain("I couldn't find a team or person named");
  });

  test("AC-S5-10 member role can use the assistant and gets the flagship answer", async ({ page }) => {
    await signInAs(page, "member@acme.test");
    await expect(page.getByRole("link", { name: /AI Assistant/ }).first()).toBeVisible();
    await page.goto("/assistant");
    await page.getByRole("button", { name: FLAGSHIP }).click();
    const a = page.locator('section[aria-label="Assistant answer"]');
    await expect(a.locator('ul a[href^="/projects/"]')).toHaveCount(2);
    await expect(a.getByText("Rule-based", { exact: true })).toBeVisible();
  });

  test("keyboard: Enter sends, Shift+Enter inserts a newline; Ctrl+K opens the assistant from anywhere", async ({ page }) => {
    await owner(page);
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL(/\/assistant/);
    const box = page.getByLabel("Ask the assistant");
    await expect(box).toBeFocused();
    await box.fill("line one");
    await box.press("Shift+Enter");
    await box.type("line two");
    expect(await box.inputValue()).toBe("line one\nline two");
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(0);
    await box.press("Enter");
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(1);
    await expect(box).toHaveValue("");

    // Ctrl+K quick-ask from another page, and the header button
    await page.goto("/projects");
    await page.waitForLoadState("networkidle"); // let the global key listener hydrate
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL(/\/assistant/);
    await page.goto("/customers");
    await page.getByRole("link", { name: /Ask AI/ }).click();
    await expect(page).toHaveURL(/\/assistant/);
  });

  test("500-character cap: input is limited, counter shows it, 500 chars is accepted", async ({ page }) => {
    await owner(page);
    await page.goto("/assistant");
    const box = page.getByLabel("Ask the assistant");
    await box.pressSequentially("x".repeat(20));
    await box.fill("");
    await box.fill("a".repeat(600));
    expect((await box.inputValue()).length).toBe(500);
    await expect(page.getByText("500/500")).toBeVisible();
    await box.press("Enter");
    await expect(page.locator('section[aria-label="Assistant answer"]')).toHaveCount(1);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  });

  test("375px: no horizontal scroll on the assistant, including a long answer", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await owner(page);
    await page.goto("/assistant");
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await noScroll()).toBe(true);
    await page.getByRole("button", { name: FLAGSHIP }).click();
    await expect(page.locator('section[aria-label="Assistant answer"]')).toBeVisible();
    expect(await noScroll()).toBe(true);
    await ask(page, "What is the workload of the Development team?");
    expect(await noScroll()).toBe(true);
    await ask(page, "Which tasks are overdue?");
    expect(await noScroll()).toBe(true);
  });
});
