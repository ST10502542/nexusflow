import { expect, test, type Browser, type Page } from "@playwright/test";

const BASE = "http://localhost:3100";
const run = Date.now().toString(36);
const password = "password123";
const ownerEmail = `s2-owner-${run}@e2e.test`;
const mgrEmail = `s2-mgr-${run}@e2e.test`;
const memEmail = `s2-mem-${run}@e2e.test`;

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: BASE });
  return { ctx, page: await ctx.newPage() };
}

async function signupOwner(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Olive Owner");
  await page.getByLabel("Company").fill(`S2 Co ${run}`);
  await page.getByLabel("Work email").fill(ownerEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function createInviteLink(page: Page, role: string): Promise<string> {
  await page.goto("/team");
  await page.getByRole("tab", { name: "Invites" }).click();
  await page.getByRole("button", { name: "Invite person" }).click();
  await page.getByRole("dialog").getByLabel("Role").selectOption(role);
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  return link;
}

async function accept(page: Page, link: string, name: string, email: string) {
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Join workspace" }).click();
}

let mgrLink = "";
let memLink = "";

test.describe.serial("SLICE-2 people, invites, notifications, activity", () => {
  test("AC-S7-1 owner creates invites and sees pending list; link is copyable", async ({ page }) => {
    await signupOwner(page);
    mgrLink = await createInviteLink(page, "manager");
    expect(mgrLink).toMatch(/\/invite\/[\w-]+$/);
    memLink = await createInviteLink(page, "member");
    await page.goto("/team");
    await page.getByRole("tab", { name: "Invites" }).click();
    await expect(page.getByRole("button", { name: "Revoke manager invite" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke member invite" })).toBeVisible();
    // owner may offer admin too
    await page.getByRole("button", { name: "Invite person" }).click();
    await expect(page.getByRole("dialog").getByLabel("Role").locator("option")).toHaveText(["admin", "manager", "member"]);
  });

  test("AC-S7-2/S7-3 invitee joins with the invited role; link cannot be reused", async ({ browser }) => {
    const a = await newPage(browser);
    await accept(a.page, mgrLink, "Mia Manager", mgrEmail);
    await a.page.waitForURL(/\/dashboard/);
    await a.ctx.close();

    const b = await newPage(browser);
    await b.page.goto(mgrLink);
    await expect(b.page.getByText("This invite is no longer valid")).toBeVisible();
    await expect(b.page.getByLabel("Your name")).toHaveCount(0);
    await b.ctx.close();
  });

  test("AC-S7-4 existing email cannot accept an invite; invite stays usable", async ({ browser }) => {
    const c = await newPage(browser);
    await accept(c.page, memLink, "Dup", ownerEmail);
    await expect(c.page.getByText("This email already has an account")).toBeVisible();
    await expect(c.page).toHaveURL(/\/invite\//);
    // still usable with a new email
    await accept(c.page, memLink, "Max Member", memEmail);
    await c.page.waitForURL(/\/dashboard/);
    await c.ctx.close();
  });

  test("AC-S7-3 unknown and revoked tokens are invalid", async ({ browser, page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    const link = await createInviteLink(page, "member");
    await page.getByRole("tab", { name: "Invites" }).click();
    await page.getByRole("button", { name: "Revoke member invite" }).click();
    await page.getByRole("button", { name: "Revoke invite" }).click();
    await expect(page.getByRole("button", { name: "Revoke member invite" })).toHaveCount(0);

    const d = await newPage(browser);
    await d.page.goto(link);
    await expect(d.page.getByText("This invite is no longer valid")).toBeVisible();
    await d.page.goto("/invite/not-a-real-token");
    await expect(d.page.getByText("This invite is no longer valid")).toBeVisible();
    await d.ctx.close();
  });

  test("AC-S7-5 employee list shows name, email, role, teams, open tasks", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.goto("/team");
    for (const t of ["Olive Owner", ownerEmail, "Mia Manager", mgrEmail, "Max Member", memEmail, "Open tasks"]) {
      await expect(page.getByText(t).first()).toBeVisible();
    }
  });

  test("AC-S11-1c/S11-2/S11-3 role change notifies target; bell shows, mark all read zeroes", async ({ browser, page }) => {
    const m = await newPage(browser);
    await m.page.goto("/login");
    await m.page.getByLabel("Email").fill(mgrEmail);
    await m.page.getByLabel("Password").fill(password);
    await m.page.getByRole("button", { name: "Sign in" }).click();
    await m.page.waitForURL(/\/dashboard/);

    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.goto("/team");
    await page.getByLabel("Role for Mia Manager").selectOption("admin");
    await expect(page.getByText("Role updated")).toBeVisible();
    // owner's own bell must not get a notification for own action
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

    await m.page.reload();
    const bell = m.page.getByRole("button", { name: /Notifications, 1 unread/ });
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(m.page.getByText("Your role was changed to Admin")).toBeVisible();
    await m.page.getByRole("button", { name: "Mark all as read" }).click();
    await m.page.reload();
    await expect(m.page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
    await m.ctx.close();
  });

  test("AC-S11-6 notifications API requires a session", async ({ request }) => {
    const res = await request.get("/api/notifications");
    expect(res.status()).toBe(401);
  });

  test("AC-S12-1/2/5 activity page lists member events newest first and filters by type", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.goto("/activity");
    const items = page.locator("ol > li");
    await expect(items.first()).toContainText("changed the role of");
    await expect(page.getByText("joined").first()).toBeVisible();
    await expect(items.first().locator("time")).toBeVisible();
    await page.goto("/activity?type=comment");
    await expect(page.getByText("No activity matches")).toBeVisible();
    await page.goto("/activity?type=member");
    await expect(items.first()).toBeVisible();
  });

  test("AC-S7-10 non-admin sees no invite/role/remove/team controls", async ({ browser }) => {
    const m = await newPage(browser);
    await m.page.goto("/login");
    await m.page.getByLabel("Email").fill(memEmail);
    await m.page.getByLabel("Password").fill(password);
    await m.page.getByRole("button", { name: "Sign in" }).click();
    await m.page.waitForURL(/\/dashboard/);
    await m.page.goto("/team");
    await expect(m.page.getByRole("tab", { name: "Invites" })).toHaveCount(0);
    await expect(m.page.locator("select")).toHaveCount(0);
    await expect(m.page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
    await m.page.getByRole("tab", { name: "Teams" }).click();
    await expect(m.page.getByRole("button", { name: "New team" })).toHaveCount(0);
    await m.ctx.close();
  });

  test("AC-S7-8/S7-9 owner cannot be removed; removed member loses session on next request", async ({ browser, page }) => {
    const m = await newPage(browser);
    await m.page.goto("/login");
    await m.page.getByLabel("Email").fill(memEmail);
    await m.page.getByLabel("Password").fill(password);
    await m.page.getByRole("button", { name: "Sign in" }).click();
    await m.page.waitForURL(/\/dashboard/);

    await page.goto("/login");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);
    await page.goto("/team");
    await expect(page.getByRole("button", { name: "Remove Olive Owner" })).toHaveCount(0);
    await expect(page.getByLabel("Role for Olive Owner")).toHaveCount(0);
    await page.getByRole("button", { name: "Remove Max Member" }).click();
    await page.getByRole("button", { name: "Remove member" }).click();
    await expect(page.getByText("Member removed")).toBeVisible();

    await m.page.goto("/dashboard");
    await expect(m.page).toHaveURL(/\/login/);
    // removed member sign-in is refused
    await m.page.getByLabel("Email").fill(memEmail);
    await m.page.getByLabel("Password").fill(password);
    await m.page.getByRole("button", { name: "Sign in" }).click();
    await expect(m.page.getByText("This account is no longer part of a workspace.")).toBeVisible();
    await m.ctx.close();
  });
});
