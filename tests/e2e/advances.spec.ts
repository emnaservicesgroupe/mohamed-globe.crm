// Advances and installments, done with the mouse and keyboard in Chrome, in the practice copy.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `A${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const choose = async (p: Page, name: string, text: string) => { const o = field(p, name).locator("option").filter({ hasText: text }).first(); await field(p, name).selectOption((await o.getAttribute("value"))!); };
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const main = (p: Page) => p.locator("main");
let file = "";
const sum = 200 + Math.floor(Math.random() * 600) + (1 + Math.floor(Math.random() * 98)) / 100, left = (sum - 51).toFixed(2); // a new amount each time: older runs stay in the practice copy
test.describe.configure({ mode: "serial" });

test("an agency pays an advance for a candidate; it waits, then pays the new application by itself", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new"); await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "phone").fill(`+000 ${Math.floor(Math.random() * 1e9)}`); await button(page, "Save the candidate").click();
  await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname; await page.goto(`${file}?tab=money`);
  await button(page, "Advance from a company").click(); await field(page, "partyType").selectOption("AGENCY"); await choose(page, "partyId", "Tunis"); await field(page, "amount").fill("600"); await choose(page, "accountId", "Cash box EUR"); await page.locator("dialog [name=confirmNow]").check(); await button(page, "Save the payment").click();
  await expect(page.getByText(/saved and confirmed/)).toBeVisible(); await page.goto(`${file}?tab=money`); await expect(main(page)).toContainText("Advance, not used yet"); await expect(main(page)).toContainText("EUR 600.00");
  await page.goto(`${file}?tab=applications`); await button(page, "New application").click(); await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract"); await button(page, "Create the application").click(); await expect(main(page).getByText("New Candidate").first()).toBeVisible();
  await page.goto(`${file}?tab=money`); await expect(main(page).locator("tbody tr").first()).toContainText("EUR 1,400.00"); await expect(main(page)).not.toContainText("Advance, not used yet");
});
test("the rest is divided into installments; a late one is red and reaches the dashboard, finance and report", async ({ page }) => {
  await login(page, "Accounting"); await page.goto(`${file}?tab=money`); await button(page, "Installments").click();
  await expect(page.locator("#plan-a")).toHaveValue("600"); await page.locator("#plan-n").fill("2"); await button(page, "Divide the amount").click();
  const amounts = page.locator("dialog [name=partAmount]"); await expect(amounts).toHaveCount(3); expect(await amounts.evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))).toEqual(["600", "700", "700"]);
  await amounts.nth(2).fill("699"); await button(page, "Save the installments").click(); await expect(page.getByText(/installments add up to EUR 1,999.00/)).toBeVisible(); await amounts.nth(2).fill("700");
  await page.locator("dialog [name=partOn]").nth(0).fill(day(-20)); await page.locator("dialog [name=partOn]").nth(1).fill(day(-3)); await page.locator("dialog [name=partOn]").nth(2).fill(day(12)); await shot(page, "plan-form"); await button(page, "Save the installments").click();
  // The window says "Saved", or closes when the schedule row it belongs to is redrawn with the new installments.
  await expect(page.locator("dialog[open] [role=status]").getByText("Saved").or(main(page).getByTestId("schedule").getByText("1/3"))).toBeVisible();
  await page.goto(`${file}?tab=money`); const row = main(page).getByTestId("schedule"); await expect(row).toContainText("1/3"); await expect(row).toContainText("Overdue"); await expect(row).toContainText("Scheduled"); await shot(page, "plan-candidate");
  await page.goto("/dashboard"); await expect(main(page).locator("tr", { hasText: "Installments late" })).toContainText(/EUR [\d,]*\d/); await shot(page, "dashboard-money");
  await page.goto("/finance?currency=EUR"); await expect(main(page).getByText("Installments: late and next 30 days")).toBeVisible(); await shot(page, "finance-advances"); await page.goto("/finance/reports?name=installments"); await expect(main(page).locator("tr", { hasText: tag }).first()).toContainText("700.00");
  for (const n of ["accounts", "advances", "installments"]) for (const f of ["xlsx", "csv", "pdf"]) { const r = await page.request.get(`/api/export/${n}?format=${f}`); expect(r.status(), `${n} ${f}`).toBe(200); expect((await r.body()).length).toBeGreaterThan(100); }
});
test("a general advance to a recruitment company is visible, and the unused part can come back", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/partners/recruiters"); await main(page).locator("a[href^='/partners/recruiters/']:not([href$='/new'])").first().click(); await page.waitForURL(/recruiters\/[0-9a-f-]{36}/); const base = new URL(page.url()).pathname;
  await button(page, "Pay an advance").click(); await expect(field(page, "forCandidateId")).toBeVisible(); await field(page, "amount").fill(sum.toFixed(2)); await choose(page, "accountId", "Cash box EUR"); await page.locator("dialog [name=confirmNow]").check(); await button(page, "Save the payment").click(); await expect(page.getByText(/saved and confirmed/)).toBeVisible();
  await page.goto(`${base}?tab=money`); const row = main(page).locator("tr", { hasText: `EUR ${sum.toFixed(2)}` }).first(); await expect(row).toContainText("General"); await shot(page, "partner-advances"); await row.getByRole("link", { name: "Use or give back" }).click();
  await button(page, "We got the advance back").click(); await field(page, "amount").fill("51"); await choose(page, "accountId", "Cash box EUR"); await field(page, "reason").fill("TEST"); page.once("dialog", (d) => d.accept()); await page.locator("dialog[open] button.btn-main").click();
  await expect(main(page)).toContainText("Given back"); await expect(main(page)).toContainText(`EUR ${left}`); await page.goto("/finance/reports?name=advances"); await expect(main(page).locator("tr", { hasText: sum.toFixed(2) }).first()).toContainText(left);
});
test("the agency sees its own advance, and everything fits on a phone and in Arabic", async ({ page, context }) => {
  await login(page, "Agency account"); await page.goto("/portal?tab=money"); await expect(main(page)).toContainText(`For candidate: TEST ${tag}`); await context.clearCookies();
  await login(page, "Super Admin"); const lang = async (l: string) => { await page.setViewportSize({ width: 1360, height: 850 }); await page.goto("/dashboard"); await page.locator("header select").selectOption(l); await expect(page.locator("html")).toHaveAttribute("lang", l); };
  try {
    await lang("ar"); await page.setViewportSize({ width: 375, height: 812 });
    for (const u of [`${file}?tab=money`, "/dashboard", "/finance", "/finance/reports?name=installments", "/finance/reports?name=advances", "/finance/reports?name=accounts"]) { await page.goto(u); await expect(page.locator("html")).toHaveAttribute("dir", "rtl"); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), u).toBeLessThanOrEqual(0); }
    await page.goto(`${file}?tab=money`); await expect(main(page)).toContainText("الأقساط"); await shot(page, "money-phone-ar");
    await page.setViewportSize({ width: 1360, height: 850 }); await page.goto(`${file}?tab=money`); await button(page, "الأقساط").click(); await shot(page, "plan-ar");
  } finally { await lang("en"); }
});
