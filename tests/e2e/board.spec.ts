import { expect, test, type Browser, type Page } from "@playwright/test";

const BASE = "http://localhost:3100";
const run = Date.now().toString(36);
const password = "password123";
const ownerEmail = `s4-owner-${run}@e2e.test`;
const memEmail = `s4-mem-${run}@e2e.test`;
const otherEmail = `s4-other-${run}@e2e.test`;
const proj = `Board ${run}`;

async function signup(page: Page, name: string, company: string, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Company").fill(company);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
}

const col = (page: Page, name: string) => page.locator(`section[aria-label^="${name},"]`);
const card = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });

async function newTask(
  page: Page,
  f: { title: string; description?: string; assignee?: string; priority?: string; due?: string },
) {
  await page.getByRole("button", { name: "New task" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Title").fill(f.title);
  if (f.description) await dlg.getByLabel("Description").fill(f.description);
  if (f.assignee) await dlg.getByLabel("Assignee").selectOption({ label: f.assignee });
  if (f.priority) await dlg.getByLabel("Priority").selectOption({ label: f.priority });
  if (f.due) await dlg.getByLabel("Due date").fill(f.due);
  await dlg.getByRole("button", { name: "Create task" }).click();
  await expect(dlg).toBeHidden();
}

async function moveVia(page: Page, title: string, to: string) {
  await page.getByRole("button", { name: `Move ${title} to…` }).click();
  await page.getByRole("menuitem", { name: to }).click();
  await expect(page.getByText(`Moved to ${to}`).first()).toBeVisible(); // server acknowledged
}

/** The move toast is optimistic, so poll server state by reloading until the card is in the column. */
async function persisted(page: Page, column: string, title: string) {
  await expect(async () => {
    await page.reload();
    await expect(col(page, column).getByText(title)).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 10000 });
}

let projectUrl = "";
let taskUrl = "";
let created = false;

test.describe.serial("SLICE-4 board, tasks, my tasks", () => {
  test.beforeEach(async ({ page }) => {
    if (!created) return;
    await login(page, ownerEmail);
  });

  test("AC-S4-1/2/5 board has four columns; create task lands in To Do with card details; empty title rejected", async ({ page }) => {
    await signup(page, "Olga Owner", `S4 Co ${run}`, ownerEmail);
    created = true;
    await page.goto("/projects");
    await page.getByRole("button", { name: "New project" }).first().click();
    await page.getByRole("dialog").getByLabel("Name").fill(proj);
    await page.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[\w-]+$/);
    projectUrl = new URL(page.url()).pathname;

    for (const c of ["To Do", "In Progress", "Blocked", "Done"]) await expect(col(page, c)).toBeVisible();

    // failure: empty title
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Create task" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(col(page, "To Do")).toHaveAttribute("aria-label", "To Do, 0 tasks");

    await newTask(page, { title: `Alpha ${run}`, description: "first", assignee: "Olga Owner", priority: "High", due: "2020-01-01" });
    await expect(col(page, "To Do").getByText(`Alpha ${run}`)).toBeVisible();
    const a = card(page, `Alpha ${run}`);
    await expect(a).toContainText("High");
    await expect(a).toContainText("Overdue");
    await expect(a).toContainText("OO"); // initials of Olga Owner
    await expect(a.getByTitle("Comments")).toContainText("0");
    await expect(a.getByTitle("Attachments")).toContainText("0");

    await newTask(page, { title: `Beta ${run}` }); // defaults: medium, unassigned
    await expect(col(page, "To Do").getByText(`Beta ${run}`)).toBeVisible();
    await expect(card(page, `Beta ${run}`)).toContainText("Medium");
    await expect(card(page, `Beta ${run}`)).toContainText("Unassigned");
    await expect(card(page, `Beta ${run}`)).not.toContainText("Overdue");
    // new tasks go to the bottom
    const titles = await col(page, "To Do").getByRole("listitem").allInnerTexts();
    expect(titles.findIndex((t) => t.includes("Alpha"))).toBeLessThan(titles.findIndex((t) => t.includes("Beta")));
  });

  test("AC-S4-3/8 move via menu changes status, persists after refresh; Done is never overdue", async ({ page }) => {
    await page.goto(projectUrl);
    await moveVia(page, `Alpha ${run}`, "Done");
    await expect(col(page, "Done").getByText(`Alpha ${run}`)).toBeVisible();
    await persisted(page, "Done", `Alpha ${run}`);
    await expect(col(page, "To Do").getByText(`Alpha ${run}`)).toHaveCount(0);
    await expect(card(page, `Alpha ${run}`)).not.toContainText("Overdue");

    await moveVia(page, `Beta ${run}`, "In Progress");
    await persisted(page, "In Progress", `Beta ${run}`);

    // moving back out of Done makes it overdue again
    await moveVia(page, `Alpha ${run}`, "To Do");
    await persisted(page, "To Do", `Alpha ${run}`);
    await expect(card(page, `Alpha ${run}`)).toContainText("Overdue");
    await moveVia(page, `Alpha ${run}`, "Done");
    await persisted(page, "Done", `Alpha ${run}`);
  });

  test("AC-S4-4 keyboard-only: move menu opened and operated with the keyboard persists", async ({ page }) => {
    await page.goto(projectUrl);
    const btn = page.getByRole("button", { name: `Move Beta ${run} to…` });
    await btn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Blocked" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Blocked" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Moved to Blocked").first()).toBeVisible();
    await persisted(page, "Blocked", `Beta ${run}`);
    await moveVia(page, `Beta ${run}`, "In Progress");
    await persisted(page, "In Progress", `Beta ${run}`);
  });

  test("AC-S4-6/7 edit saves; stale second save is rejected and first save kept", async ({ page, browser }) => {
    await page.goto(projectUrl);
    await page.getByRole("link", { name: `Beta ${run}` }).click();
    await page.waitForURL(/\/tasks\/[\w-]+$/);
    taskUrl = new URL(page.url()).pathname;

    // second user (same owner account, second browser context) opens the same version
    const ctx2 = await (browser as Browser).newContext({ baseURL: BASE });
    const p2 = await ctx2.newPage();
    await login(p2, ownerEmail);
    await p2.goto(taskUrl);
    await expect(p2.getByLabel("Title")).toHaveValue(`Beta ${run}`);

    await page.getByLabel("Title").fill(`Beta first ${run}`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Task saved")).toBeVisible();

    await p2.getByLabel("Title").fill(`Beta second ${run}`);
    await p2.getByRole("button", { name: "Save changes" }).click();
    await expect(p2.getByRole("alert").filter({ hasText: "This task was changed by someone else, refresh to see the latest" })).toBeVisible();
    await p2.getByRole("button", { name: "Load latest" }).click();
    await expect(p2.getByLabel("Title")).toHaveValue(`Beta first ${run}`);
    await ctx2.close();

    await page.reload();
    await expect(page.getByLabel("Title")).toHaveValue(`Beta first ${run}`);
  });

  test("AC-S4-9 / AC-S11-1a My tasks: only my open tasks, overdue first, then due date", async ({ page }) => {
    await page.goto(projectUrl);
    await newTask(page, { title: `Later ${run}`, assignee: "Olga Owner", due: "2099-01-01" });
    await newTask(page, { title: `Late ${run}`, assignee: "Olga Owner", due: "2020-03-01" });
    await newTask(page, { title: `Sooner ${run}`, assignee: "Olga Owner", due: "2098-01-01" });
    await newTask(page, { title: `Nobody ${run}` });
    await expect(card(page, `Nobody ${run}`)).toBeVisible();
    await expect(card(page, `Late ${run}`)).toBeVisible();
    await expect(card(page, `Sooner ${run}`)).toBeVisible();

    await page.goto("/my-tasks");
    const rows = (await page.getByRole("row").allInnerTexts()).filter((r) => r.includes(run));
    const idx = (s: string) => rows.findIndex((r) => r.includes(`${s} ${run}`));
    expect(idx("Late")).toBeGreaterThanOrEqual(0);
    expect(idx("Late")).toBeLessThan(idx("Sooner"));
    expect(idx("Sooner")).toBeLessThan(idx("Later"));
    expect(idx("Nobody")).toBe(-1); // unassigned
    expect(idx("Alpha")).toBe(-1); // Done
    expect(rows.find((r) => r.includes(`Late ${run}`))).toContain("Overdue");
    expect(rows.find((r) => r.includes(`Late ${run}`))).toContain(proj);
  });

  test("AC-S4-6 member can create/edit any task but cannot delete another's; sees only own My tasks", async ({ page, browser }) => {
    await page.goto("/team");
    await page.getByRole("tab", { name: "Invites" }).click();
    await page.getByRole("button", { name: "Invite person" }).click();
    await page.getByRole("dialog").getByLabel("Role").selectOption("member");
    await page.getByRole("button", { name: "Create link" }).click();
    const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();

    const ctx = await (browser as Browser).newContext({ baseURL: BASE });
    const m = await ctx.newPage();
    await m.goto(link);
    await m.getByLabel("Your name").fill("Mel Member");
    await m.getByLabel("Work email").fill(memEmail);
    await m.getByLabel("Password").fill(password);
    await m.getByRole("button", { name: "Join workspace" }).click();
    await m.waitForURL(/\/dashboard/);

    await m.goto("/my-tasks");
    await expect(m.getByText("You're all caught up")).toBeVisible();

    // member edits the owner's task
    await m.goto(taskUrl);
    await expect(m.getByRole("button", { name: /^Delete / })).toHaveCount(0);
    await m.getByLabel("Title").fill(`Beta by member ${run}`);
    await m.getByRole("button", { name: "Save changes" }).click();
    await expect(m.getByText("Task saved")).toBeVisible();

    // member creates a task, assigns it to self, and may delete their own
    await m.goto(projectUrl);
    await newTask(m, { title: `Mem task ${run}`, assignee: "Mel Member" });
    await expect(card(m, `Mem task ${run}`)).toBeVisible();
    await m.goto("/my-tasks");
    await expect(m.getByRole("row").filter({ hasText: `Mem task ${run}` })).toHaveCount(1);
    await expect(m.getByRole("row").filter({ hasText: `Late ${run}` })).toHaveCount(0);
    await m.getByRole("link", { name: `Mem task ${run}` }).click();
    await m.waitForURL(/\/tasks\/[\w-]+$/);
    await expect(m.getByRole("button", { name: `Delete Mem task ${run}` })).toBeVisible();
    await m.getByRole("button", { name: `Delete Mem task ${run}` }).click();
    await m.getByRole("alertdialog").getByRole("button", { name: "Delete task" }).click();
    await m.waitForURL(/\/projects\//);
    await expect(card(m, `Mem task ${run}`)).toHaveCount(0);

    // owner's assignment notified the member? (AC-S11-1a) owner assigns a task to the member
    await page.goto(projectUrl);
    await newTask(page, { title: `For Mel ${run}`, assignee: "Mel Member" });
    await expect(card(page, `For Mel ${run}`)).toBeVisible();
    await m.goto("/my-tasks");
    await expect(m.getByRole("row").filter({ hasText: `For Mel ${run}` })).toHaveCount(1);
    await ctx.close();
  });

  test("owner deletes a task after confirmation", async ({ page }) => {
    await page.goto(projectUrl);
    await page.getByRole("link", { name: `For Mel ${run}` }).click();
    await page.getByRole("button", { name: `Delete For Mel ${run}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete task" }).click();
    await page.waitForURL(/\/projects\//);
    await expect(card(page, `For Mel ${run}`)).toHaveCount(0);
  });

  test("AC-S1-8 another workspace cannot open the board or task; signed-out is redirected", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    const o = await ctx.newPage();
    await signup(o, "Otto Other", `Other S4 ${run}`, otherEmail);
    await o.goto(projectUrl);
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await o.goto(taskUrl);
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await o.goto("/my-tasks");
    await expect(o.getByText("You're all caught up")).toBeVisible();
    await ctx.close();

    const ctx2 = await browser.newContext({ baseURL: BASE });
    const p = await ctx2.newPage();
    await p.goto("/my-tasks");
    await expect(p).toHaveURL(/\/login/);
    await p.goto(taskUrl);
    await expect(p).toHaveURL(/\/login/);
    await ctx2.close();
  });

  test("AC-S4-3 pointer drag between columns persists", async ({ page }) => {
    await page.goto(projectUrl);
    await newTask(page, { title: `Drag ${run}` });
    await expect(card(page, `Drag ${run}`)).toBeVisible();
    const grip = page.getByRole("button", { name: new RegExp(`^Drag Drag ${run}`) });
    await grip.scrollIntoViewIfNeeded();
    const from = (await grip.boundingBox())!;
    const to = (await col(page, "Done").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 20, { steps: 5 });
    await page.waitForTimeout(200);
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 25 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await expect(col(page, "Done").getByText(`Drag ${run}`)).toBeVisible();
    await persisted(page, "Done", `Drag ${run}`);
  });

  test("AC-S4-4 keyboard drag (grip, Space, ArrowRight, Space) between columns persists", async ({ page }) => {
    await page.goto(projectUrl);
    await newTask(page, { title: `Key ${run}` });
    await moveVia(page, `Key ${run}`, "In Progress");
    await newTask(page, { title: `Filler ${run}` });
    await moveVia(page, `Filler ${run}`, "Blocked");
    const grip = page.getByRole("button", { name: new RegExp(`^Drag Key ${run}`) });
    await grip.focus();
    await page.keyboard.press("Space");
    await page.waitForTimeout(300); // dnd-kit attaches its key listeners asynchronously
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    await expect(col(page, "Blocked").getByText(`Key ${run}`)).toBeVisible();
    await persisted(page, "Blocked", `Key ${run}`);
  });
});
