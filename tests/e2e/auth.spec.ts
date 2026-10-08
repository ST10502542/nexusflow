import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36);
const email = `owner-${run}@e2e.test`;
const password = "password123";

async function signup(page: Page, opts: { name?: string; company?: string; email?: string; password?: string }) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(opts.name ?? "Eve Owner");
  await page.getByLabel("Company").fill(opts.company ?? "E2E Co");
  await page.getByLabel("Work email").fill(opts.email ?? email);
  await page.getByLabel("Password").fill(opts.password ?? password);
  await page.getByRole("button", { name: "Create workspace" }).click();
}

async function logout(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
}

test.describe.serial("SLICE-1 auth", () => {
  test("AC-S1-1/S1-7 signup lands on dashboard with empty state", async ({ page }) => {
    await signup(page, {});
    await page.waitForURL(/\/dashboard/);
    await expect(page.getByText("Create your first project").first()).toBeVisible();
  });

  test("AC-S1-6 logout ends session; app pages redirect to login", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    await logout(page);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("AC-S1-5 valid login lands on dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("AC-S1-5 bad password and unknown email show the same generic error", async ({ page }) => {
    for (const [e, p] of [[email, "wrongpassword"], [`nobody-${run}@e2e.test`, password]]) {
      await page.goto("/login");
      await page.getByLabel("Email").fill(e);
      await page.getByLabel("Password").fill(p);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByText("Invalid email or password")).toBeVisible();
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("AC-S1-2 duplicate email shows Email already in use", async ({ page }) => {
    await signup(page, { company: "Other Co" });
    await expect(page.getByText("Email already in use")).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test("AC-S1-3 short password gives a field-level message", async ({ page }) => {
    await signup(page, { email: `short-${run}@e2e.test`, password: "short" });
    await expect(page.getByText("Password must be at least 8 characters")).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test("AC-S1-3 blank company gives a field-level message", async ({ page }) => {
    await signup(page, { email: `blank-${run}@e2e.test`, company: "   " });
    await expect(page.getByText("Company name is required")).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test("AC-S1-6 signed-out visit to /dashboard redirects to /login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
