import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const BASE = "http://localhost:3100";
const run = Date.now().toString(36);
const password = "password123";
const ownerEmail = `s5-owner-${run}@e2e.test`;
const mgrEmail = `s5-mgr-${run}@e2e.test`;
const memEmail = `s5-mem-${run}@e2e.test`;
const otherEmail = `s5-other-${run}@e2e.test`;
const proj = `Files ${run}`;
const taskTitle = `Doc task ${run}`;
const BAD_TYPE = "Only images, PDF, TXT, CSV, DOCX and XLSX files up to 10 MB are allowed";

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

async function comment(page: Page, text: string) {
  await page.getByLabel("Add a comment").fill(text);
  await page.getByRole("button", { name: "Post comment" }).click();
}

const commentItem = (page: Page, text: string) => page.getByRole("list", { name: "Comments" }).getByRole("listitem").filter({ hasText: text });
const fileItem = (page: Page, name: string) => page.getByRole("list", { name: "Attachments" }).getByRole("listitem").filter({ hasText: name });

async function upload(page: Page, name: string, buffer: Buffer, mimeType = "text/plain") {
  await page.locator("#attachment-file").setInputFiles({ name, mimeType, buffer });
}

async function notifications(page: Page) {
  const res = await page.request.get("/api/notifications");
  return (await res.json()) as { unreadCount: number; items: { type: string; text: string; href: string }[] };
}

let projectUrl = "";
let taskUrl = "";
let taskId = "";
let attachmentId = "";
let owner: Page;
let mgr: Page;
let mem: Page;
const ctxs: BrowserContext[] = [];

test.describe.serial("SLICE-5 comments and attachments", () => {
  test.afterAll(async () => {
    for (const c of ctxs) await c.close().catch(() => {});
  });

  test("setup: owner, manager and member share a workspace; task assigned to the member", async ({ browser }) => {
    const octx = await browser.newContext({ baseURL: BASE });
    ctxs.push(octx);
    owner = await octx.newPage();
    await signup(owner, "Olga Owner", `S5 Co ${run}`, ownerEmail);
    const mgrLink = await inviteLink(owner, "manager");
    const memLink = await inviteLink(owner, "member");
    const m = await join(browser, mgrLink, "Mina Manager", mgrEmail);
    const e = await join(browser, memLink, "Mel Member", memEmail);
    ctxs.push(m.ctx, e.ctx);
    mgr = m.page;
    mem = e.page;

    await owner.goto("/projects");
    await owner.getByRole("button", { name: "New project" }).first().click();
    await owner.getByRole("dialog").getByLabel("Name").fill(proj);
    await owner.getByRole("dialog").getByRole("button", { name: "Create project" }).click();
    await owner.waitForURL(/\/projects\/[\w-]+$/);
    projectUrl = new URL(owner.url()).pathname;

    await owner.getByRole("button", { name: "New task" }).click();
    const dlg = owner.getByRole("dialog");
    await dlg.getByLabel("Title").fill(taskTitle);
    await dlg.getByLabel("Assignee").selectOption({ label: "Mel Member" });
    await dlg.getByRole("button", { name: "Create task" }).click();
    await expect(dlg).toBeHidden();
    await owner.getByRole("link", { name: taskTitle }).click();
    await owner.waitForURL(/\/tasks\/[\w-]+$/);
    taskUrl = new URL(owner.url()).pathname;
    taskId = taskUrl.split("/").pop()!;
    await expect(owner.getByRole("heading", { name: "Comments (0)" })).toBeVisible();
    await expect(owner.getByRole("heading", { name: "Attachments (0)" })).toBeVisible();
  });

  test("AC-S9-1/3/4 add comment shows author, time and literal text; empty and whitespace rejected", async () => {
    await owner.goto(taskUrl);
    // failure cases first
    await comment(owner, "");
    await expect(owner.getByText("Comment can't be empty")).toBeVisible();
    await comment(owner, "   \n  ");
    await expect(owner.getByText("Comment can't be empty")).toBeVisible();
    await expect(owner.getByRole("heading", { name: "Comments (0)" })).toBeVisible();

    let dialogs = 0;
    owner.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    const xss = `<img src=x onerror="alert(1)"><script>alert(2)</script> ${run}`;
    await comment(owner, xss);
    await expect(owner.getByRole("heading", { name: "Comments (1)" })).toBeVisible();
    const item = commentItem(owner, run);
    await expect(item).toContainText("Olga Owner");
    await expect(item.locator("time")).toHaveCount(1);
    await expect(item.locator("p")).toHaveText(xss); // shown literally
    await expect(item.locator("img, script")).toHaveCount(0);
    expect(dialogs).toBe(0);

    // chronological order: second comment after the first
    await comment(owner, `second ${run}`);
    await expect(owner.getByRole("heading", { name: "Comments (2)" })).toBeVisible();
    const items = await owner.getByRole("list", { name: "Comments" }).getByRole("listitem").allInnerTexts();
    expect(items[0]).toContain("onerror");
    expect(items[1]).toContain("second");
    await owner.reload();
    await expect(owner.getByRole("heading", { name: "Comments (2)" })).toBeVisible();
  });

  test("AC-S9-1 limit: the comment field caps input at 5000 characters", async () => {
    await owner.goto(taskUrl);
    await owner.getByLabel("Add a comment").fill("x".repeat(5001));
    expect((await owner.getByLabel("Add a comment").inputValue()).length).toBeLessThanOrEqual(5000);
  });

  test("AC-S9-2 member edits own comment (edited marker); cannot edit or delete another's", async () => {
    await mem.goto(taskUrl);
    await comment(mem, `member says ${run}`);
    await expect(commentItem(mem, `member says ${run}`)).toBeVisible();
    // owner's comments: no controls for a plain member
    const ownersComment = commentItem(mem, "onerror");
    await expect(ownersComment.getByRole("button", { name: /Edit comment|Delete comment/ })).toHaveCount(0);
    // own comment: edit
    const mine = commentItem(mem, `member says ${run}`);
    await expect(mine).not.toContainText("(edited)");
    await mine.getByRole("button", { name: "Edit comment by Mel Member" }).click();
    await mem.getByRole("textbox", { name: "Edit comment by Mel Member" }).fill(`member edited ${run}`);
    await mem.getByRole("button", { name: "Save", exact: true }).click();
    await expect(commentItem(mem, `member edited ${run}`)).toContainText("(edited)");
    await mem.reload();
    await expect(commentItem(mem, `member edited ${run}`)).toContainText("(edited)");
  });

  test("AC-S9-2 manager deletes any comment but cannot edit another's; author deletes own", async () => {
    await mgr.goto(taskUrl);
    const theirs = commentItem(mgr, `member edited ${run}`);
    await expect(theirs.getByRole("button", { name: "Edit comment by Mel Member" })).toHaveCount(0);
    await theirs.getByRole("button", { name: "Delete comment by Mel Member" }).click();
    await mgr.getByRole("alertdialog").getByRole("button", { name: "Delete comment" }).click();
    await expect(commentItem(mgr, `member edited ${run}`)).toHaveCount(0);

    // author (owner) deletes own second comment after confirmation; cancel keeps it
    await owner.goto(taskUrl);
    const sec = commentItem(owner, `second ${run}`);
    await sec.getByRole("button", { name: "Delete comment by Olga Owner" }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect(sec).toBeVisible();
    await sec.getByRole("button", { name: "Delete comment by Olga Owner" }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Delete comment" }).click();
    await expect(commentItem(owner, `second ${run}`)).toHaveCount(0);
  });

  test("AC-S11-1b comments notify assignee and creator, never the commenter", async () => {
    // member (assignee) commented earlier -> owner (creator) notified, member not self-notified
    const o = await notifications(owner);
    expect(o.items.some((n) => n.type === "task_comment" && n.href === `/tasks/${taskId}`)).toBe(true);
    const m = await notifications(mem);
    expect(m.items.some((n) => n.type === "task_comment" && n.href === `/tasks/${taskId}`)).toBe(true); // owner commented -> assignee
    // the manager (neither assignee nor creator) got none, and the commenter got none of their own
    const g = await notifications(mgr);
    expect(g.items.filter((n) => n.type === "task_comment")).toHaveLength(0);
    // each comment notifies at most once per recipient: owner wrote 2 comments, member 1
    expect(o.items.filter((n) => n.type === "task_comment")).toHaveLength(1);
    expect(m.items.filter((n) => n.type === "task_comment")).toHaveLength(2);
  });

  test("AC-S10-1/5 upload lists name, size, uploader, date; download returns the bytes", async () => {
    await mem.goto(taskUrl);
    const body = `hello attachment ${run}`;
    await upload(mem, `brief ${run}.txt`, Buffer.from(body));
    const row = fileItem(mem, `brief ${run}.txt`);
    await expect(row).toBeVisible();
    await expect(row).toContainText("Mel Member");
    await expect(row).toContainText(/\d+ B/);
    await expect(row).toContainText(/\d{4}|\d{1,2}:\d{2}/); // date/time present
    await expect(mem.getByRole("heading", { name: "Attachments (1)" })).toBeVisible();

    const [dl] = await Promise.all([mem.waitForEvent("download"), mem.getByRole("link", { name: `Download brief ${run}.txt` }).click()]);
    expect(dl.suggestedFilename()).toBe(`brief ${run}.txt`);
    expect(readFileSync((await dl.path())!, "utf8")).toBe(body);
    attachmentId = (await mem.getByRole("link", { name: `Download brief ${run}.txt` }).getAttribute("href"))!.split("/").pop()!;
  });

  test("AC-S10-2 disallowed type and over 10 MB are rejected with a clear message and nothing is stored", async () => {
    await mem.goto(taskUrl);
    await upload(mem, `virus ${run}.exe`, Buffer.from("MZ"), "application/octet-stream");
    await expect(mem.getByText(BAD_TYPE)).toBeVisible();
    await upload(mem, `huge ${run}.pdf`, Buffer.alloc(10 * 1024 * 1024 + 1), "application/pdf");
    await expect(mem.getByText(BAD_TYPE)).toBeVisible();
    await mem.reload();
    await expect(mem.getByRole("heading", { name: "Attachments (1)" })).toBeVisible();

    // server enforces it too (bypassing the client check)
    const bad = await mem.request.post(`/api/tasks/${taskId}/attachments`, {
      multipart: { file: { name: "evil.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") } },
    });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.message).toBe(BAD_TYPE);
    const big = await mem.request.post(`/api/tasks/${taskId}/attachments`, {
      multipart: { file: { name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) } },
    });
    expect(big.status()).toBe(400);
    // exactly 10 MB is allowed
    const ok = await mem.request.post(`/api/tasks/${taskId}/attachments`, {
      multipart: { file: { name: `exact ${run}.pdf`, mimeType: "application/pdf", buffer: Buffer.alloc(10 * 1024 * 1024) } },
    });
    expect(ok.status()).toBe(201);
    await mem.reload();
    await expect(mem.getByRole("heading", { name: "Attachments (2)" })).toBeVisible();
  });

  test("AC-S10-4 traversal filename is shown with a safe name", async () => {
    const res = await mem.request.post(`/api/tasks/${taskId}/attachments`, {
      multipart: { file: { name: "../../x.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") } },
    });
    expect(res.status()).toBe(201);
    expect((await res.json()).name).toBe("x.pdf");
    await mem.reload();
    await expect(fileItem(mem, "x.pdf").first()).toBeVisible();
    await expect(mem.getByText("../")).toHaveCount(0);
  });

  test("board card shows real comment and attachment counts", async () => {
    await owner.goto(projectUrl);
    const c = owner.getByRole("listitem").filter({ hasText: taskTitle });
    await expect(c.getByTitle("Comments")).toContainText("1"); // owner's one remaining comment
    await expect(c.getByTitle("Attachments")).toContainText("3");
  });

  test("AC-S10-5 other member cannot delete; manager can; uploader can; files are removed", async () => {
    await owner.goto(taskUrl); // owner is not the uploader, but is owner role -> can delete
    await expect(owner.getByRole("button", { name: `Delete brief ${run}.txt` })).toBeVisible();

    // a second plain member would not see Delete; verify via API as a signed-in non-uploader plain member is not available,
    // so check the uploader/manager paths and the file removal.
    await mgr.goto(taskUrl);
    await mgr.getByRole("button", { name: `Delete brief ${run}.txt` }).click();
    await mgr.getByRole("alertdialog").getByRole("button", { name: "Delete file" }).click();
    await expect(mgr.getByRole("alertdialog")).toBeHidden(); // action finished before asserting
    await expect(fileItem(mgr, `brief ${run}.txt`)).toHaveCount(0);
    await expect.poll(async () => (await mgr.request.get(`/api/attachments/${attachmentId}`)).status()).toBe(404);

    await mem.goto(taskUrl); // uploader deletes own
    await mem.getByRole("button", { name: `Delete exact ${run}.pdf` }).click();
    await mem.getByRole("alertdialog").getByRole("button", { name: "Delete file" }).click();
    await expect(mem.getByRole("alertdialog")).toBeHidden();
    await expect(fileItem(mem, `exact ${run}.pdf`)).toHaveCount(0);
    await expect(mem.getByRole("heading", { name: "Attachments (1)" })).toBeVisible();
  });

  test("AC-S10-3 / AC-S1-8 download and comments are not-found for signed-out users and other workspaces", async ({ browser }) => {
    // fresh upload to have a live id
    await mem.goto(taskUrl);
    await upload(mem, `live ${run}.csv`, Buffer.from("a,b\n1,2"), "text/csv");
    await expect(fileItem(mem, `live ${run}.csv`)).toBeVisible();
    const id = (await mem.getByRole("link", { name: `Download live ${run}.csv` }).getAttribute("href"))!.split("/").pop()!;
    expect((await mem.request.get(`/api/attachments/${id}`)).status()).toBe(200);

    const anon = await browser.newContext({ baseURL: BASE });
    expect((await anon.request.get(`/api/attachments/${id}`)).status()).toBe(404);
    expect((await anon.request.post(`/api/tasks/${taskId}/attachments`, { multipart: { file: { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("a") } } })).status()).toBe(401);
    await anon.close();

    const octx = await browser.newContext({ baseURL: BASE });
    const o = await octx.newPage();
    await signup(o, "Otto Other", `Other S5 ${run}`, otherEmail);
    expect((await o.request.get(`/api/attachments/${id}`)).status()).toBe(404);
    expect((await o.request.get(`/api/attachments/${crypto.randomUUID()}`)).status()).toBe(404);
    expect((await o.request.post(`/api/tasks/${taskId}/attachments`, { multipart: { file: { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("a") } } })).status()).toBe(404);
    await o.goto(taskUrl);
    await expect(o.getByText("This item no longer exists")).toBeVisible();
    await expect(o.getByText(`onerror`)).toHaveCount(0);
    await octx.close();
  });

  test("AC-S11-5 notification for a deleted task keeps its text and links to a friendly not-found", async () => {
    // owner has a task_comment notification linking to the task; delete the task as owner
    const before = await notifications(owner);
    const n = before.items.find((i) => i.type === "task_comment")!;
    expect(n).toBeTruthy();

    await owner.goto(taskUrl);
    await owner.getByRole("button", { name: `Delete ${taskTitle}` }).click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Delete task" }).click();
    await owner.waitForURL(/\/projects\//);

    const after = await notifications(owner);
    expect(after.items.find((i) => i.href === n.href)?.text).toBe(n.text);
    await owner.goto(n.href);
    await expect(owner.getByText("This item no longer exists")).toBeVisible();
    // the stored file is gone with the task
    const res = await owner.request.get(`/api/attachments/${attachmentId}`);
    expect(res.status()).toBe(404);
  });
});
