// Company logos: added on the company page, seen next to the name on the candidate page and in the list.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `L${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const choose = async (p: Page, name: string, text: string) => { const o = field(p, name).locator("option").filter({ hasText: text }).first(); await field(p, name).selectOption((await o.getAttribute("value"))!); };
const logo = (p: Page, name: string) => p.locator("main").locator("a, span", { hasText: name }).locator("img[src^='/api/files/']").first();
test.describe.configure({ mode: "serial" });

test("the manager adds logos on the company pages", async ({ page }) => {
  await login(page, "Super Admin");
  for (const [kind, name] of [["agencies", "TEST Agency Tunis"], ["employers", "TEST Hotel Roma"]]) {
    await page.goto(`/partners/${kind}`); await page.getByRole("link", { name, exact: true }).first().click(); await page.waitForURL(new RegExp(`${kind}/[0-9a-f-]{36}`));
    await expect(page.getByText(/Add the logo|Change the logo/).first()).toBeVisible();
    await page.locator("main input[type=file]").first().setInputFiles("public/brand/gb-logo.png");
    await expect(page.locator("main img[src^='/api/files/']").first()).toBeVisible(); await expect(page.getByText("Change the logo").first()).toBeVisible();
  }
  await shot(page, "company-logo");
});
test("the candidate page and the list show the logo with the name", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await choose(page, "agencyId", "TEST Agency Tunis"); await page.locator("main form button").filter({ hasText: "Save the candidate" }).click();
  await page.waitForURL(/candidates\/[0-9a-f-]{36}/); const file = new URL(page.url()).pathname;
  await page.goto(`${file}?tab=applications`); await page.getByRole("button", { name: "New application", exact: true }).click(); await field(page, "destination").selectOption("IT"); await choose(page, "employerId", "TEST Hotel Roma"); await page.getByRole("button", { name: "Create the application" }).click(); await expect(page.locator("main").getByText("New Candidate").first()).toBeVisible();
  await page.goto(file); await expect(logo(page, "TEST Agency Tunis")).toBeVisible(); await expect(logo(page, "TEST Hotel Roma")).toBeVisible(); await shot(page, "candidate-logos");
  await page.goto(`/candidates?q=${tag}`); const row = page.locator("main tbody tr", { hasText: tag }); await expect(row.locator("img[src^='/api/files/']")).toHaveCount(2); await shot(page, "list-logos");
});
