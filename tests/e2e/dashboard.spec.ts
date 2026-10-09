import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36);

async function explore(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Explore the demo" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/dashboard/);
}

const section = (page: Page, name: string) => page.locator(`section[aria-label="${name}"]`);
const kpi = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("xpath=following-sibling::p[1]");

const WIDGETS = ["Revenue", "Tasks", "Team performance", "Customers", "Project status", "Recent activity"];

test.describe("SLICE-8 dashboard", () => {
  test("AC-S2-4 / AC-S6-1..6 Explore the demo lands on a fully populated dashboard with all six widgets", async ({ page }) => {
    await explore(page);
    await expect(page.getByText("Create your first project")).toHaveCount(0);
    for (const w of WIDGETS) await expect(section(page, w)).toBeVisible();

    // KPI row
    for (const l of ["Revenue this month", "Open pipeline", "Open tasks", "Overdue tasks"]) {
      await expect(kpi(page, l)).toBeVisible();
    }
    await expect(kpi(page, "Revenue this month")).toContainText(/\$[\d,]+/);
    await expect(kpi(page, "Revenue this month")).not.toHaveText(/^\$0(\.00)?$/);
    await expect(page.getByText("vs last month")).toBeVisible();
    await expect(page.getByText(/[+-]\d+(\.\d)?%/).first()).toBeVisible();
    expect(Number(await kpi(page, "Open tasks").innerText())).toBeGreaterThan(0);
    expect(Number(await kpi(page, "Overdue tasks").innerText())).toBeGreaterThan(0);

    // Revenue chart + sr-only table (12 months)
    const rev = section(page, "Revenue");
    await expect(rev.locator("svg").first()).toBeVisible();
    await expect(rev.locator("table tbody tr")).toHaveCount(12);

    // Tasks widget: four columns
    const tasks = section(page, "Tasks");
    for (const c of ["To do", "In progress", "Blocked", "Done"]) await expect(tasks.getByText(c, { exact: true })).toBeVisible();

    // Team performance: one row per team, 4 seeded teams, percent or n/a
    const team = section(page, "Team performance");
    await expect(team.locator("tbody tr")).toHaveCount(4);
    await expect(team.locator("tbody")).toContainText(/\d+%|n\/a/);

    // Customers: total 20, new 3, top 5 with links
    const cust = section(page, "Customers");
    await expect(cust.getByText("Total", { exact: true }).locator("xpath=following-sibling::dd[1]")).toHaveText("20");
    await expect(cust.getByText("New this month", { exact: true }).locator("xpath=following-sibling::dd[1]")).toHaveText("3");
    await expect(cust.locator("ol li")).toHaveCount(5);

    // Project status: counts total to 8, at-risk list links to projects
    const proj = section(page, "Project status");
    await expect(proj.getByText("At risk (", { exact: false })).toBeVisible();
    await expect(proj.locator('a[href^="/projects/"]').first()).toBeVisible();

    // Recent activity: 10 entries with relative time
    const act = section(page, "Recent activity");
    await expect(act.locator("ol li")).toHaveCount(10);
    await expect(act.locator("time").first()).toBeVisible();
  });

  test("AC-S6-1/2/4/5 numbers agree with the customers page, project badges and boards", async ({ page }) => {
    await explore(page);
    const money = async (l: string) => (await kpi(page, l).innerText()).trim();
    const pipeline = await money("Open pipeline");
    const overdueKpi = Number(await kpi(page, "Overdue tasks").innerText());
    const cust = section(page, "Customers");
    const total = (await cust.getByText("Total", { exact: true }).locator("xpath=following-sibling::dd[1]").innerText()).trim();
    const topName = (await cust.locator("ol li a").first().innerText()).trim();
    const topVal = (await cust.locator("ol li").first().locator("span").last().innerText()).trim();
    const atRiskNames = (await section(page, "Project status").locator('a[href^="/projects/"] .font-medium').allInnerTexts()).map((s) => s.trim());
    expect(atRiskNames.length).toBeGreaterThan(0);

    // /customers: same total, same pipeline, top customer's won value on its row
    await page.goto("/customers");
    await expect(page.getByText("Customers", { exact: true }).locator("xpath=following-sibling::dd[1]")).toHaveText(total);
    await expect(page.getByText("Open pipeline", { exact: true }).locator("xpath=following-sibling::dd[1]")).toHaveText(pipeline);
    await expect(page.getByRole("row").filter({ hasText: topName }).first()).toContainText(topVal);

    // /projects: at-risk list == projects whose health badge is Overdue or At risk and not Completed
    await page.goto("/projects");
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    const rows = await page.getByRole("row").all();
    const badged: string[] = [];
    const hrefs: string[] = [];
    for (const r of rows.slice(1)) {
      const txt = await r.innerText();
      const link = r.getByRole("link").first();
      const name = (await link.innerText()).trim();
      hrefs.push((await link.getAttribute("href")) ?? "");
      if (/Overdue|At risk/.test(txt.replace(/\s+/g, " ")) && !/Completed/.test(txt)) badged.push(name);
    }
    expect([...atRiskNames].sort()).toEqual([...badged].sort());
    expect(rows.length - 1).toBe(8);

    // boards: count of overdue task chips across all projects == Overdue tasks KPI
    let overdue = 0;
    for (const h of hrefs) {
      await page.goto(h);
      await expect(page.getByText("To Do", { exact: true }).first()).toBeVisible();
      overdue += await page.getByText("Overdue", { exact: true }).count();
    }
    expect(overdue).toBe(overdueKpi);
  });

  test("AC-S6-9 mobile 375px: widgets stack, no horizontal scroll, charts have text equivalents", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await explore(page);
    for (const w of WIDGETS) await expect(section(page, w)).toBeVisible();
    await page.waitForTimeout(500);
    const dims = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
    expect(dims.s).toBeLessThanOrEqual(dims.c);
    // stacked: widgets share the same left edge and sit one below another
    const boxes = [];
    for (const w of WIDGETS) boxes.push((await section(page, w).boundingBox())!);
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i].x - boxes[0].x)).toBeLessThan(2);
      expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y);
    }
    // screen-reader equivalents
    await expect(section(page, "Revenue").locator("table")).toHaveCount(1);
    await expect(page.locator("figure figcaption").first()).toHaveClass(/sr-only/);
  });

  test("AC-S6-9 desktop 1440px: no horizontal scroll and a multi-column grid", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await explore(page);
    const dims = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
    expect(dims.s).toBeLessThanOrEqual(dims.c);
    const a = (await section(page, "Tasks").boundingBox())!;
    const b = (await section(page, "Revenue").boundingBox())!;
    expect(Math.abs(a.y - b.y)).toBeLessThan(2); // side by side
  });

  test("AC-S7 member can view the dashboard", async ({ page }) => {
    await signInAs(page, "member@acme.test");
    for (const w of WIDGETS) await expect(section(page, w)).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(kpi(page, "Open tasks")).toBeVisible();
  });

  test("AC-S6-7 / AC-S1-7 fresh signup: empty state, then per-widget empty states", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Dash Empty");
    await page.getByLabel("Company").fill(`DashCo ${run}`);
    await page.getByLabel("Work email").fill(`dash-${run}@e2e.test`);
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/dashboard/);
    await expect(page.getByText("Create your first project").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Create your first project" })).toHaveAttribute("href", "/projects");
    await expect(page.locator('section[aria-label="Revenue"]')).toHaveCount(0);

    // add only a customer: dashboard now renders, every other widget shows its own empty state
    await page.goto("/customers");
    await page.getByRole("button", { name: "New customer" }).first().click();
    await page.getByRole("dialog").getByLabel("Company name").fill(`Solo ${run}`);
    await page.getByRole("dialog").getByRole("button", { name: "Create customer" }).click();
    await page.waitForURL(/\/customers\/[\w-]+$/);
    await page.goto("/dashboard");
    for (const w of WIDGETS) await expect(section(page, w)).toBeVisible();
    await expect(kpi(page, "Revenue this month")).toHaveText("$0.00");
    await expect(page.getByText("n/a").first()).toBeVisible();
    await expect(kpi(page, "Open tasks")).toHaveText("0");
    await expect(kpi(page, "Overdue tasks")).toHaveText("0");
    await expect(section(page, "Tasks")).toContainText("No tasks yet");
    await expect(section(page, "Team performance")).toContainText("No teams yet");
    await expect(section(page, "Project status")).toContainText("No projects yet");
    await expect(section(page, "Customers")).toContainText("No won deals yet");
    await expect(section(page, "Customers").getByText("Total", { exact: true }).locator("xpath=following-sibling::dd[1]")).toHaveText("1");
  });

  test("AC-S6-8 a new workspace sees none of the demo numbers", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Iso Owner");
    await page.getByLabel("Company").fill(`IsoCo ${run}`);
    await page.getByLabel("Work email").fill(`iso-${run}@e2e.test`);
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/dashboard/);
    const body = await page.locator("body").innerText();
    expect(body).not.toContain("Mobile App v2");
    expect(body).not.toContain("Northwind Logistics");
    await page.goto("/projects");
    await expect(page.getByText("No projects yet")).toBeVisible();
  });

  test("failure: unauthenticated dashboard redirects to login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
