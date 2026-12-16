// The candidate page: header actions, numbered steps you can click, documents checklist, assignment box.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `P${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
test.describe.configure({ mode: "serial" });
let file = "";

test("the overview shows progress, steps, documents and the next action", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "phone").fill(`+355 69 ${String(Date.now()).slice(-7)}`); await page.locator("main form button").filter({ hasText: "Save the candidate" }).click();
  await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname;
  await page.goto(file); const main = page.locator("main");
  await expect(main.getByRole("link", { name: "Call" })).toHaveAttribute("href", /^tel:/);
  await expect(main.getByText("No application yet.")).toBeVisible();
  await expect(main.getByRole("link", { name: /Create the first application/ })).toBeVisible();
  await expect(main.getByText("0 of 3 in the file")).toBeVisible();

  await page.goto(`${file}?tab=applications`); await page.getByRole("button", { name: "New application", exact: true }).click(); await field(page, "destination").selectOption("IT"); await page.getByRole("button", { name: "Create the application" }).click(); await expect(main.getByText("New Candidate").first()).toBeVisible();
  await page.goto(file);
  const steps = main.getByRole("list", { name: new RegExp(`Stage · TEST ${tag}`) });
  await expect(steps.locator('[aria-current="step"]')).toContainText("New Candidate");
  await steps.getByRole("button", { name: /Documents Required/ }).click();
  await expect(steps.locator('[aria-current="step"]')).toContainText("Documents Required");
  await page.reload(); await expect(steps.locator('[aria-current="step"]')).toContainText("Documents Required");
  // going back asks for a reason first
  await steps.getByRole("button", { name: /New Candidate/ }).click(); await expect(main.getByRole("textbox", { name: "Note or reason" })).toBeVisible();
  await main.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(steps.locator('[aria-current="step"]')).toContainText("Documents Required");
  await shot(page, "candidate-page");
});

test("the assignment box saves the responsible employee only", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(file);
  const box = page.locator("main form").filter({ has: page.locator("[name=assignedTo]") });
  const staff = box.locator("[name=assignedTo] option").filter({ hasText: /^TEST/ }).last(), v = (await staff.getAttribute("value"))!, who = (await staff.textContent())!.trim();
  await box.locator("[name=assignedTo]").selectOption(v); await box.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.locator("main").getByText("Saved").first()).toBeVisible();
  await page.reload(); await expect(page.locator("main form [name=assignedTo]")).toHaveValue(v);
  await page.goto(`${file}?tab=history`); await expect(page.locator("main").getByText(/assignedTo/).first()).toBeVisible();
  expect(who.length).toBeGreaterThan(0);
});

test("staff without money rights see no money on the new page", async ({ page }) => {
  await login(page, "HR manager"); await page.goto(file);
  await expect(page.locator("main").getByText("Next best action")).toBeVisible();
  await expect(page.locator("main").getByText(/Balance to collect|Selling price/)).toHaveCount(0);
});
