// Changing the stage straight from the candidate list, in table and card view, with the same rules as inside.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `S${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const menu = (p: Page) => p.locator("main").getByRole("combobox", { name: new RegExp(`Stage · TEST ${tag}`) }).first();
test.describe.configure({ mode: "serial" });

test("the stage changes from the table and the card without opening the candidate", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await page.locator("main form button").filter({ hasText: "Save the candidate" }).click();
  await page.waitForURL(/candidates\/[0-9a-f-]{36}/); const file = new URL(page.url()).pathname;
  await page.goto(`${file}?tab=applications`); await page.getByRole("button", { name: "New application", exact: true }).click(); await field(page, "destination").selectOption("IT"); await page.getByRole("button", { name: "Create the application" }).click(); await expect(page.locator("main").getByText("New Candidate").first()).toBeVisible();

  // forward: no reason needed, saved at once
  await page.goto(`/candidates?q=${tag}`); await expect(menu(page)).toHaveValue("NEW");
  await menu(page).selectOption("DOCS_REQUIRED"); await expect(menu(page)).toHaveValue("DOCS_REQUIRED");
  await page.reload(); await expect(menu(page)).toHaveValue("DOCS_REQUIRED"); await shot(page, "list-stage");

  // reject: a reason is asked first, nothing changes until Move
  await menu(page).selectOption("REJECTED"); const why = page.locator("main").getByRole("textbox", { name: "Note or reason" });
  await expect(why).toBeVisible(); await page.reload(); await expect(menu(page)).toHaveValue("DOCS_REQUIRED");
  await menu(page).selectOption("REJECTED"); await why.fill("TEST not suitable"); await page.locator("main").getByRole("button", { name: "Move", exact: true }).click();
  await expect(why).toBeHidden(); await page.reload(); await expect(menu(page)).toHaveValue("REJECTED");

  // card view has the same menu; the history inside shows both moves with the reason
  await page.goto(`/candidates?q=${tag}&view=cards`); await expect(menu(page)).toHaveValue("REJECTED"); await shot(page, "card-stage");
  await page.goto("/candidates?view=cards"); await shot(page, "cards-all");
  await page.goto(`${file}?tab=applications`); await expect(page.locator("main").getByText("TEST not suitable").first()).toBeVisible();
});

test("staff without the right to move applications see the stage only", async ({ page }) => {
  await login(page, "Accounting"); await page.goto(`/candidates?q=${tag}`);
  await expect(page.locator("main tbody tr", { hasText: tag })).toBeVisible(); await expect(menu(page)).toHaveCount(0);
});
