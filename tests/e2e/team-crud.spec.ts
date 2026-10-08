import { expect, test } from "@playwright/test";

const run = Date.now().toString(36);

test("AC-S7-6 owner creates and deletes teams; names unique case-insensitively", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Tina Teams");
  await page.getByLabel("Company").fill(`Teams Co ${run}`);
  await page.getByLabel("Work email").fill(`s2-teams-${run}@e2e.test`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/dashboard/);
  await page.goto("/team");
  await page.getByRole("tab", { name: "Teams" }).click();
  const create = async (name: string) => {
    await page.getByRole("button", { name: "New team" }).click();
    await page.getByLabel("Team name").fill(name);
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  };
  await create("Dev");
  await expect(page.getByRole("heading", { name: "Dev" })).toBeVisible();
  // the create dialog must close after success
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await create("dev");
  await expect(page.getByText("A team with this name already exists")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Delete Dev" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete team" }).click();
  await expect(page.getByRole("button", { name: "Delete Dev" })).toHaveCount(0);
});
