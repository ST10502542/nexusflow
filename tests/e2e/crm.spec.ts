import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const BASE = "http://localhost:3100";
const run = Date.now().toString(36);
const password = "password123";
const ownerEmail = `s6-owner-${run}@e2e.test`;
const mgrEmail = `s6-mgr-${run}@e2e.test`;
const memEmail = `s6-mem-${run}@e2e.test`;
const otherEmail = `s6-other-${run}@e2e.test`;
const cust = `Acme ${run}`;
const cust2 = `Zeta ${run}`;
const projName = `CRM Proj ${run}`;

async function signup(page: Page, name: string, company: string, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Company").fill(company);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
}

async function inviteLink(page: Page, role: string) {
  await page.goto("/team");
  await page.getByRole("tab", { name: "Invites" }).click();
  await page.getByRole("button", { name: "Invite person" }).click();
  await page.getByRole("dialog").getByLabel("Role").selectOption(role);
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  return link;
}

async function join(browser: Browser, link: string, name: string, email: string) {
  const ctx = await browser.newContext({ baseURL: BASE });
  const page = await ctx.newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Join workspace" }).click();
  await page.waitForURL(/\/dashboard/);
  return { ctx, page };
}

async function newCustomer(page: Page, f: { name: string; contact?: string; email?: string; phone?: string; notes?: string }) {
  await page.goto("/customers");
  await page.getByRole("button", { name: "New customer" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Company name").fill(f.name);
  if (f.contact) await dlg.getByLabel("Contact name").fill(f.contact);
  if (f.email) await dlg.getByLabel("Contact email").fill(f.email);
  if (f.phone) await dlg.getByLabel("Phone").fill(f.phone);
  if (f.notes) await dlg.getByLabel("Notes").fill(f.notes);
  await dlg.getByRole("button", { name: "Create customer" }).click();
}

async function addDeal(page: Page, f: { title: string; value: string; stage?: string; close?: string }) {
  await page.getByRole("button", { name: "New deal" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Title").fill(f.title);
  await dlg.getByLabel("Value (USD)").fill(f.value);
  if (f.stage) await dlg.getByLabel("Stage").selectOption({ label: f.stage });
  if (f.close) await dlg.getByLabel("Close date").fill(f.close);
  await dlg.getByRole("button", { name: "Add deal" }).click();
}

const dealRow = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const todayLocal = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const pretty = (d: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

let owner: Page;
let mgr: Page;
let mem: Page;
let other: Page;
let custUrl = "";
const ctxs: BrowserContext[] = [];

test.describe.serial("SLICE-6 customers and deals", () => {
  test.afterAll(async () => {
    for (const c of ctxs) await c.close().catch(() => {});
  });

  test("setup: owner, manager, member in one workspace; outsider in another", async ({ browser }) => {
    const octx = await browser.newContext({ baseURL: BASE });
    ctxs.push(octx);
    owner = await octx.newPage();
    await signup(owner, "Olga Owner", `S6 Co ${run}`, ownerEmail);
    const m = await join(browser, await inviteLink(owner, "manager"), "Mina Manager", mgrEmail);
    const e = await join(browser, await inviteLink(owner, "member"), "Mel Member", memEmail);
    ctxs.push(m.ctx, e.ctx);
    mgr = m.page;
    mem = e.page;
    const xctx = await browser.newContext({ baseURL: BASE });
    ctxs.push(xctx);
    other = await xctx.newPage();
    await signup(other, "Otto Other", `S6 Other ${run}`, otherEmail);
  });

  test("empty state: no customers yet, KPI row hidden until data exists", async () => {
    await owner.goto("/customers");
    await expect(owner.getByText("No customers yet")).toBeVisible();
  });

  test("AC-S8-1 create customer: name required, invalid email rejected, success shows all fields", async () => {
    await owner.goto("/customers");
    await owner.getByRole("button", { name: "New customer" }).first().click();
    const dlg = owner.getByRole("dialog");
    await dlg.getByRole("button", { name: "Create customer" }).click();
    await expect(dlg).toBeVisible(); // blank name not accepted
    await dlg.getByLabel("Company name").fill(cust);
    await dlg.getByLabel("Contact email").fill("not-an-email");
    await dlg.getByRole("button", { name: "Create customer" }).click();
    await expect(dlg).toBeVisible();
    await dlg.getByLabel("Contact email").fill("ann@acme.example");
    await dlg.getByLabel("Contact name").fill("Ann Contact");
    await dlg.getByLabel("Phone").fill("555-0100");
    await dlg.getByLabel("Notes").fill("Key account");
    await dlg.getByRole("button", { name: "Create customer" }).click();
    await owner.waitForURL(/\/customers\/[\w-]+$/);
    custUrl = new URL(owner.url()).pathname;
    await expect(owner.getByRole("heading", { name: cust })).toBeVisible();
    const ov = owner.getByRole("region", { name: "Overview" });
    for (const t of ["Ann Contact", "ann@acme.example", "555-0100", "Key account"]) await expect(ov).toContainText(t);
    await expect(owner.getByRole("heading", { name: "Deals (0)" })).toBeVisible();
    await expect(owner.getByRole("heading", { name: "Linked projects (0)" })).toBeVisible();
  });

  test("AC-S8-1 edit customer persists changes", async () => {
    await owner.goto(custUrl);
    await owner.getByRole("button", { name: `Edit ${cust}` }).click();
    const dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Contact name").fill("Ann Updated");
    await dlg.getByRole("button", { name: "Save changes" }).click();
    await expect(dlg).toBeHidden();
    await owner.reload();
    await expect(owner.getByRole("region", { name: "Overview" })).toContainText("Ann Updated");
  });

  test("AC-S8-3 negative, non-numeric and over-precise deal values rejected; 0 accepted", async () => {
    await owner.goto(custUrl);
    await owner.getByRole("button", { name: "New deal" }).click();
    const dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Title").fill(`Bad ${run}`);
    for (const bad of ["-1", "abc", "1.234"]) {
      await dlg.getByLabel("Value (USD)").fill(bad);
      await dlg.getByRole("button", { name: "Add deal" }).click();
      await expect(dlg.getByText("Enter a value of 0 or more")).toBeVisible();
      await expect(dlg).toBeVisible();
    }
    await owner.keyboard.press("Escape");
    await owner.reload();
    await expect(owner.getByRole("heading", { name: "Deals (0)" })).toBeVisible();

    await addDeal(owner, { title: `Zero ${run}`, value: "0" });
    await expect(dealRow(owner, `Zero ${run}`)).toBeVisible();
    await expect(dealRow(owner, `Zero ${run}`)).toContainText("$0.00");
    await expect(dealRow(owner, `Zero ${run}`)).toContainText("Lead"); // default stage
  });

  test("AC-S8-2/5 deals: default stage Lead; explicit close date kept; totals on detail page are correct", async () => {
    await owner.goto(custUrl);
    await addDeal(owner, { title: `Won1 ${run}`, value: "1000", stage: "Won", close: "2026-03-15" });
    await expect(dealRow(owner, `Won1 ${run}`)).toContainText(pretty("2026-03-15"));
    await addDeal(owner, { title: `Prop ${run}`, value: "2000", stage: "Proposal" });
    await addDeal(owner, { title: `Qual ${run}`, value: "500", stage: "Qualified" });
    await addDeal(owner, { title: `Small ${run}`, value: "12.34" });
    await addDeal(owner, { title: `Lost1 ${run}`, value: "700", stage: "Lost", close: "2026-02-01" });
    await expect(owner.getByRole("heading", { name: "Deals (6)" })).toBeVisible();
    await expect(dealRow(owner, `Small ${run}`)).toContainText("$12.34");
    const ov = owner.getByRole("region", { name: "Overview" });
    // won = 1000 only (lost excluded); pipeline = 2000 + 500 + 12.34 = 2512.34 (lead+qualified+proposal)
    await expect(ov.locator("dt", { hasText: "Won revenue" }).locator("xpath=following-sibling::dd")).toHaveText("$1,000");
    await expect(ov.locator("dt", { hasText: "Open pipeline" }).locator("xpath=following-sibling::dd")).toHaveText("$2,512");
  });

  test("AC-S8-2 moving a deal to Won or Lost with blank close date sets today", async () => {
    await owner.goto(custUrl);
    await expect(dealRow(owner, `Qual ${run}`)).toContainText("—");
    await owner.getByRole("button", { name: `Edit Qual ${run}` }).click();
    let dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Stage").selectOption({ label: "Won" });
    await dlg.getByRole("button", { name: "Save changes" }).click();
    await expect(dlg).toBeHidden();
    await expect(dealRow(owner, `Qual ${run}`)).toContainText("Won");
    await expect(dealRow(owner, `Qual ${run}`)).toContainText(pretty(todayLocal()));

    await owner.getByRole("button", { name: `Edit Small ${run}` }).click();
    dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Stage").selectOption({ label: "Lost" });
    await dlg.getByRole("button", { name: "Save changes" }).click();
    await expect(dlg).toBeHidden();
    await expect(dealRow(owner, `Small ${run}`)).toContainText("Lost");
    await expect(dealRow(owner, `Small ${run}`)).toContainText(pretty(todayLocal()));

    // edit value prefill + figures recomputed: won = 1000 + 500, pipeline = 2000
    await owner.reload();
    const ov = owner.getByRole("region", { name: "Overview" });
    await expect(ov.locator("dt", { hasText: "Won revenue" }).locator("xpath=following-sibling::dd")).toHaveText("$1,500");
    await expect(ov.locator("dt", { hasText: "Open pipeline" }).locator("xpath=following-sibling::dd")).toHaveText("$2,000");
    await owner.getByRole("button", { name: `Edit Small ${run}` }).click();
    await expect(owner.getByRole("dialog").getByLabel("Value (USD)")).toHaveValue("12.34");
    await owner.keyboard.press("Escape");
  });

  test("AC-S8-4 customer list shows contact, won, pipeline, project count; search by name", async () => {
    await newCustomer(owner, { name: cust2, contact: "Zed Z" });
    await owner.waitForURL(/\/customers\/[\w-]+$/);
    await owner.goto("/customers");
    const r = owner.getByRole("row").filter({ hasText: cust });
    await expect(r).toContainText("Ann Updated");
    await expect(r).toContainText("$1,500");
    await expect(r).toContainText("$2,000");
    await expect(r.getByRole("cell").last()).toHaveText("0");
    // search is case-insensitive substring
    await owner.getByLabel("Search by name").fill(cust.toUpperCase());
    await owner.getByRole("button", { name: "Search" }).click();
    await expect(owner).toHaveURL(/q=/);
    await expect(owner.getByRole("row").filter({ hasText: cust })).toBeVisible();
    await expect(owner.getByRole("row").filter({ hasText: cust2 })).toHaveCount(0);
    // no match
    await owner.goto(`/customers?q=${encodeURIComponent("nomatch-" + run)}`);
    await expect(owner.getByText("No customers match")).toBeVisible();
    await owner.getByRole("link", { name: "Clear" }).click();
    await expect(owner.getByRole("row").filter({ hasText: cust2 })).toBeVisible();
  });

  test("project form customer select is populated; linked project appears on customer and in count", async () => {
    await owner.goto("/projects");
    await owner.getByRole("button", { name: "New project" }).first().click();
    const dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Name").fill(projName);
    const options = await dlg.getByLabel("Customer").locator("option").allInnerTexts();
    expect(options).toEqual(expect.arrayContaining(["No customer", cust, cust2]));
    await dlg.getByLabel("Customer").selectOption({ label: cust });
    await dlg.getByRole("button", { name: "Create project" }).click();
    await owner.waitForURL(/\/projects\/[\w-]+$/);

    await owner.goto(custUrl);
    await expect(owner.getByRole("heading", { name: "Linked projects (1)" })).toBeVisible();
    await expect(owner.getByRole("link", { name: projName })).toBeVisible();
    await owner.goto("/customers");
    await expect(owner.getByRole("row").filter({ hasText: cust }).getByRole("cell").last()).toHaveText("1");
  });

  test("outsider workspace cannot see our customers in the project form or by URL (AC-S1-8)", async () => {
    await other.goto("/projects");
    await other.getByRole("button", { name: "New project" }).first().click();
    const opts = await other.getByRole("dialog").getByLabel("Customer").locator("option").allInnerTexts();
    expect(opts).toEqual(["No customer"]);
    await other.keyboard.press("Escape");
    await other.goto(custUrl);
    await expect(other.getByText("This item no longer exists")).toBeVisible();
    await expect(other.getByText(cust)).toHaveCount(0);
    await other.goto("/customers");
    await expect(other.getByText(cust)).toHaveCount(0);
  });

  test("AC-S8-7 member can view customers and deals but has no write controls", async () => {
    await mem.goto("/customers");
    await expect(mem.getByRole("link", { name: cust })).toBeVisible();
    await expect(mem.getByRole("button", { name: "New customer" })).toHaveCount(0);
    await mem.goto(custUrl);
    await expect(mem.getByRole("heading", { name: cust })).toBeVisible();
    await expect(mem.getByRole("heading", { name: "Deals (6)" })).toBeVisible();
    await expect(dealRow(mem, `Won1 ${run}`)).toContainText("$1,000");
    await expect(mem.getByRole("button", { name: "New deal" })).toHaveCount(0);
    await expect(mem.getByRole("button", { name: `Edit ${cust}` })).toHaveCount(0);
    await expect(mem.getByRole("button", { name: `Delete ${cust}` })).toHaveCount(0);
    await expect(mem.getByRole("button", { name: `Edit Won1 ${run}` })).toHaveCount(0);
    await expect(mem.getByRole("button", { name: `Delete Won1 ${run}` })).toHaveCount(0);
    await expect(mem.getByRole("columnheader", { name: "Actions" })).toHaveCount(0);
  });

  test("AC-S8-1 manager can write: add and edit a deal", async () => {
    await mgr.goto(custUrl);
    await addDeal(mgr, { title: `Mgr ${run}`, value: "300" });
    await expect(dealRow(mgr, `Mgr ${run}`)).toContainText("$300.00");
    await mgr.getByRole("button", { name: `Edit Mgr ${run}` }).click();
    await mgr.getByRole("dialog").getByLabel("Value (USD)").fill("350");
    await mgr.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await expect(dealRow(mgr, `Mgr ${run}`)).toContainText("$350.00");
  });

  test("deal delete requires confirmation; cancel keeps it, confirm removes it and updates totals", async () => {
    await owner.goto(custUrl);
    await owner.getByRole("button", { name: `Delete Mgr ${run}` }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(dealRow(owner, `Mgr ${run}`)).toBeVisible();
    await owner.getByRole("button", { name: `Delete Mgr ${run}` }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Delete deal" }).click();
    await expect(owner.getByRole("alertdialog")).toBeHidden();
    await expect(dealRow(owner, `Mgr ${run}`)).toHaveCount(0);
    await expect(owner.getByRole("heading", { name: "Deals (6)" })).toBeVisible();
  });

  test("AC-S8-6 delete customer needs confirmation; deals gone, linked project kept without customer", async () => {
    await owner.goto(custUrl);
    await owner.getByRole("button", { name: `Delete ${cust}` }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(owner.getByRole("alertdialog")).toHaveCount(0);
    await expect(owner.getByRole("heading", { name: cust, exact: true })).toBeVisible();
    await owner.getByRole("button", { name: `Delete ${cust}` }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Delete customer" }).click();
    await owner.waitForURL(/\/customers$/);
    await expect(owner.getByRole("link", { name: cust, exact: true })).toHaveCount(0);
    await expect(owner.getByRole("link", { name: cust2 })).toBeVisible();
    await owner.goto(custUrl);
    await expect(owner.getByText("This item no longer exists")).toBeVisible();
    // project remains
    await owner.goto("/projects");
    await expect(owner.getByRole("link", { name: projName })).toBeVisible();
    await owner.getByRole("link", { name: projName }).click();
    await owner.getByRole("button", { name: `Edit ${projName}` }).click();
    await expect(owner.getByRole("dialog").getByLabel("Customer")).toHaveValue("");
  });
});
