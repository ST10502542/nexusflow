import { expect, test, type Browser, type Page } from "@playwright/test";

const BASE = "http://localhost:3100";
const run = Date.now().toString(36);
const password = "password123";
const ownerEmail = `s3-owner-${run}@e2e.test`;
const memEmail = `s3-mem-${run}@e2e.test`;
const otherEmail = `s3-other-${run}@e2e.test`;

async function signup(page: Page, name: string, company: string, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Company").fill(company);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function newProject(
  page: Page,
  f: { name: string; team?: string; start?: string; due?: string; status?: string },
) {
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Name").fill(f.name);
  if (f.team) await dlg.getByLabel("Team").selectOption({ label: f.team });
  if (f.start) await dlg.getByLabel("Start date").fill(f.start);
  if (f.due) await dlg.getByLabel("Due date").fill(f.due);
  if (f.status) await dlg.getByLabel("Status").selectOption({ label: f.status });
  await dlg.getByRole("button", { name: "Create project" }).click();
}

const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

let memLink = "";
let foreignProjectUrl = "";

let created = false;

test.describe.serial("SLICE-3 projects + health rules", () => {
  // each test gets a fresh browser context, so sign the owner in again
  test.beforeEach(async ({ page }) => {
    if (!created) return;
    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
  });

  test("AC-S3-1/3 owner creates projects; list shows team, lead, status, due, progress, badges", async ({ page }) => {
    await signup(page, "Olga Owner", `S3 Co ${run}`, ownerEmail);
    created = true;
    await page.goto("/projects");
    await expect(page.getByText("No projects yet")).toBeVisible();

    // team to attach
    await page.goto("/team");
    await page.getByRole("tab", { name: "Teams" }).click();
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Team name").fill("Development");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Development" })).toBeVisible();

    // overdue, on a team, default status Planning
    await newProject(page, { name: `Late ${run}`, team: "Development", start: "2020-01-01", due: "2020-02-01" });
    await page.waitForURL(/\/projects\/[\w-]+$/);
    await expect(page.getByRole("heading", { name: `Late ${run}` })).toBeVisible();

    // completed with a past due date: never badged (AC-S3-6)
    await newProject(page, { name: `Done ${run}`, team: "Development", due: "2020-02-01", status: "Completed" });
    await page.waitForURL(/\/projects\/[\w-]+$/);

    // on track: far future due date
    await newProject(page, { name: `Future ${run}`, due: "2099-12-31", status: "Active" });
    await page.waitForURL(/\/projects\/[\w-]+$/);

    await page.goto("/projects");
    const late = row(page, `Late ${run}`);
    await expect(late).toContainText("Development");
    await expect(late).toContainText("Planning");
    await expect(late).toContainText("Overdue");
    await expect(late).toContainText("No tasks");
    await expect(row(page, `Done ${run}`)).not.toContainText("Overdue");
    await expect(row(page, `Done ${run}`)).not.toContainText("At risk");
    await expect(row(page, `Done ${run}`)).toContainText("Completed");
    await expect(row(page, `Future ${run}`)).not.toContainText("Overdue");
    await expect(row(page, `Future ${run}`)).not.toContainText("At risk");
  });

  test("AC-S3-2 due before start is rejected with a message and nothing is created", async ({ page }) => {
    await newProject(page, { name: `Bad dates ${run}`, start: "2030-06-10", due: "2030-06-01" });
    await expect(page.getByText("Due date can't be before the start date")).toBeVisible();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/projects");
    await expect(page.getByText(`Bad dates ${run}`)).toHaveCount(0);
  });

  test("failure: empty name is rejected", async ({ page }) => {
    await page.goto("/projects");
    await page.getByRole("button", { name: "New project" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/projects$/);
  });

  test("AC-S3-3 list filters by status and team", async ({ page }) => {
    await page.goto("/projects");
    await page.getByLabel("Status").selectOption({ label: "Completed" });
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/status=completed/);
    await expect(row(page, `Done ${run}`)).toHaveCount(1);
    await expect(row(page, `Late ${run}`)).toHaveCount(0);
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL(/\/projects$/);

    await page.getByLabel("Team").selectOption({ label: "Development" });
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(row(page, `Late ${run}`)).toHaveCount(1);
    await expect(row(page, `Future ${run}`)).toHaveCount(0);

    // filter with no result shows the filtered empty state
    await page.goto("/projects?status=on_hold");
    await expect(page.getByText("No projects match")).toBeVisible();
  });

  test("AC-S3-4 edit and status change; delete asks for confirmation", async ({ page }) => {
    await page.goto("/projects");
    await row(page, `Future ${run}`).getByRole("link", { name: `Future ${run}` }).click();
    await page.waitForURL(/\/projects\/[\w-]+$/);
    await page.getByRole("button", { name: `Edit Future ${run}` }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Name").fill(`Renamed ${run}`);
    await dlg.getByLabel("Status").selectOption({ label: "On hold" });
    await dlg.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: `Renamed ${run}` })).toBeVisible();
    await page.goto("/projects");
    await expect(row(page, `Renamed ${run}`)).toContainText("On hold");

    // cancel keeps it
    await row(page, `Renamed ${run}`).getByRole("link").click();
    await page.getByRole("button", { name: `Delete Renamed ${run}` }).click();
    await expect(page.getByRole("alertdialog")).toContainText("permanently deletes");
    await page.keyboard.press("Escape");
    await page.goto("/projects");
    await expect(row(page, `Renamed ${run}`)).toHaveCount(1);

    // confirm deletes
    await row(page, `Renamed ${run}`).getByRole("link").click();
    await page.getByRole("button", { name: `Delete Renamed ${run}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete project" }).click();
    await page.waitForURL(/\/projects$/);
    await expect(row(page, `Renamed ${run}`)).toHaveCount(0);
  });

  test("AC-S12-4 project activity page lists project events, newest first", async ({ page }) => {
    await page.goto("/projects");
    await row(page, `Late ${run}`).getByRole("link", { name: `Late ${run}` }).click();
    await page.waitForURL(/\/projects\/[\w-]+$/);
    foreignProjectUrl = new URL(page.url()).pathname;
    await page.goto(`${foreignProjectUrl}/activity`);
    await expect(page.getByRole("heading", { name: `Late ${run} activity` })).toBeVisible();
    await expect(page.getByText("Olga Owner")).toBeVisible();
    await expect(page.getByText("created", { exact: false }).first()).toBeVisible();
    await expect(page.locator("time").first()).toBeVisible();
  });

  test("AC-S3-5 member sees no create/edit/delete controls", async ({ page, browser }) => {
    // owner invites a member
    await page.goto("/team");
    await page.getByRole("tab", { name: "Invites" }).click();
    await page.getByRole("button", { name: "Invite person" }).click();
    await page.getByRole("dialog").getByLabel("Role").selectOption("member");
    await page.getByRole("button", { name: "Create link" }).click();
    memLink = await page.getByRole("textbox", { name: "Invite link" }).inputValue();

    const ctx = await (browser as Browser).newContext({ baseURL: BASE });
    const m = await ctx.newPage();
    await m.goto(memLink);
    await m.getByLabel("Your name").fill("Mel Member");
    await m.getByLabel("Work email").fill(memEmail);
    await m.getByLabel("Password").fill(password);
    await m.getByRole("button", { name: "Join workspace" }).click();
    await m.waitForURL(/\/dashboard/);

    await m.goto("/projects");
    await expect(row(m, `Late ${run}`)).toBeVisible(); // can read
    await expect(m.getByRole("button", { name: "New project" })).toHaveCount(0);
    await expect(m.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(m.getByRole("button", { name: /^Delete / })).toHaveCount(0);
    await m.goto(foreignProjectUrl);
    await expect(m.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(m.getByRole("button", { name: /^Delete / })).toHaveCount(0);
    await ctx.close();
  });

  test("AC-S1-8 another workspace cannot open or see this project; unknown id is not found", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    const o = await ctx.newPage();
    await signup(o, "Otto Other", `Other Co ${run}`, otherEmail);
    await o.goto("/projects");
    await expect(o.getByText(`Late ${run}`)).toHaveCount(0);
    await o.goto(foreignProjectUrl);
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await o.goto(`${foreignProjectUrl}/activity`);
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await o.goto("/projects/does-not-exist");
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await ctx.close();
  });

  test("signed-out visitors are redirected from /projects", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    const p = await ctx.newPage();
    await p.goto("/projects");
    await expect(p).toHaveURL(/\/login/);
    await ctx.close();
  });
});
