import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36);
const DEMO_PW = "demo1234";

async function signInAs(page: Page, email: string, password = DEMO_PW) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test.describe("SLICE-7 demo workspace", () => {
  test("AC-S2-4 Explore the demo lands on a populated dashboard as the Acme owner", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Explore the demo" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByText("Olivia Park").first()).toBeVisible();
    await expect(page.getByText("Acme Digital").first()).toBeVisible();
    await page.keyboard.press("Escape");
    // "fully populated" dashboard widgets arrive in SLICE-8 (dashboard is still the empty-state placeholder): not-coverable here.
  });

  test("AC-S2-3/S2-2 seeded scenario: overdue Development projects, customers, board with tasks", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Explore the demo" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.goto("/projects");
    const row = (n: string) => page.getByRole("row").filter({ hasText: n });
    await expect(row("Mobile App v2")).toContainText(/Overdue/);
    await expect(row("Customer Portal Rebuild")).toContainText(/Overdue/);
    await expect(row("API Gateway Migration")).toContainText(/At risk/);
    await expect(row("API Gateway Migration")).not.toContainText(/Overdue/);
    await expect(row("Data Warehouse")).toContainText("Completed");
    await expect(row("Brand Refresh")).toContainText("On hold");
    await expect(row("Q4 Campaign")).toContainText("Planning");

    await page.goto("/customers");
    await expect(page.getByText("Northwind Logistics").first()).toBeVisible();

    await page.goto("/projects");
    await page.getByRole("link", { name: "Mobile App v2" }).click();
    await page.waitForURL(/\/projects\/[^/]+$/);
    for (const col of ["To Do", "In Progress", "Blocked", "Done"]) {
      await expect(page.getByText(col, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText("Fix offline sync conflict on reconnect").first()).toBeVisible();
  });

  const roles = [
    { email: "admin@acme.test", name: "Adam Reyes", canWrite: true, canInvite: true },
    { email: "manager@acme.test", name: "Maya Chen", canWrite: true, canInvite: false },
    { email: "member@acme.test", name: "Leo Martins", canWrite: false, canInvite: false },
  ];
  for (const r of roles) {
    test(`AC-S2-5 credentials card logs in ${r.email} with role-appropriate controls`, async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("button", { name: new RegExp(`Fill sign-in form with ${r.name}`) })).toContainText(r.email);
      await page.getByRole("button", { name: new RegExp(`Fill sign-in form with ${r.name}`) }).click();
      await expect(page.getByLabel("Email")).toHaveValue(r.email);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.waitForURL(/\/dashboard/);
      await page.goto("/projects");
      const newProject = page.getByRole("button", { name: "New project" });
      if (r.canWrite) await expect(newProject.first()).toBeVisible();
      else {
        await expect(page.getByRole("link", { name: "Mobile App v2" })).toBeVisible();
        await expect(newProject).toHaveCount(0);
      }
      await page.goto("/team");
      const invites = page.getByRole("tab", { name: "Invites" });
      if (r.canInvite) await expect(invites).toBeVisible();
      else {
        await expect(page.getByRole("tab", { name: /Members|Employees|Teams/ }).first()).toBeVisible();
        await expect(invites).toHaveCount(0);
      }
    });
  }

  test("owner credentials row is listed and logs in", async ({ page }) => {
    await signInAs(page, "owner@acme.test");
    await page.waitForURL(/\/dashboard/);
    await page.goto("/projects");
    await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
  });

  test("demo account cannot be locked out by repeated failures", async ({ page }) => {
    for (let i = 0; i < 12; i++) {
      await signInAs(page, "member@acme.test", `wrong-${i}-password`);
      await expect(page.getByText(/invalid|incorrect|wrong/i).first()).toBeVisible();
    }
    await signInAs(page, "member@acme.test");
    await page.waitForURL(/\/dashboard/);
  });

  test("real accounts are still rate-limited after repeated failures", async ({ page }) => {
    const email = `lock-${run}@e2e.test`;
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Lock Test");
    await page.getByLabel("Company").fill("Lock Co");
    await page.getByLabel("Work email").fill(email);
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.context().clearCookies();
    for (let i = 0; i < 10; i++) await signInAs(page, email, `wrong-${i}-password`);
    await signInAs(page, email, "password123");
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
