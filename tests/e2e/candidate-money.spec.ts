// The owner's acceptance tests, done with the mouse and keyboard in Chrome, in the practice copy.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `M${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const choose = async (p: Page, name: string, text: string) => { const o = field(p, name).locator("option").filter({ hasText: text }).first(); await field(p, name).selectOption((await o.getAttribute("value"))!); };
const main = (p: Page) => p.locator("main");
const summary = (p: Page) => main(p).locator("section", { hasText: "Financial summary" }).first();
let file = "";
test.describe.configure({ mode: "serial" });

test("a recruiter sees the fee from the price list and cannot type another one", async ({ page }) => {
  await login(page, "Recruiter"); await page.goto("/candidates/new"); await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract");
  await expect(main(page)).toContainText("EUR 2,000.00"); await expect(page.locator("[name=plan_amount]")).toHaveCount(0);
});
test("1. the manager adds a candidate with the fee and the advance in the same form", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "phone").fill(`+000 ${Math.floor(Math.random() * 1e9)}`);
  await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract");
  await page.locator("#plan_amount").fill("1800"); await page.locator("#plan_advance").fill("300"); await field(page, "planReason").fill("TEST agreed with the candidate");
  await page.getByText("Money was received now").click(); await page.locator("#pay_amount").fill("300"); await choose(page, "accountId", "Cash box EUR");
  const box = main(page).locator("[aria-live=polite]"); await expect(box).toContainText("EUR 1,800.00"); await expect(box).toContainText("EUR 1,500.00"); await shot(page, "form-money");
  await button(page, "Save the candidate").click(); await page.waitForURL(/candidates\/[0-9a-f-]{36}\?tab=money/); file = new URL(page.url()).pathname;
  await expect(summary(page)).toContainText("EUR 1,800.00"); await expect(summary(page).locator("div", { hasText: /^Total paid/ }).first()).toContainText("EUR 300.00"); await expect(summary(page).locator("div", { hasText: /^Remaining balance/ }).first()).toContainText("EUR 1,500.00");
  await expect(main(page).locator("tbody tr", { hasText: "EUR 300.00" }).first()).toContainText("Advance");
});
test("2 and 3. two more payments: 1,300 left, then paid in full", async ({ page }) => {
  await login(page, "Accounting");
  for (const [amount, left] of [["200", "EUR 1,300.00"], ["1300", "EUR 0.00"]]) {
    await page.goto(`${file}?tab=money`); await button(page, /Add new payment/).click(); await field(page, "amount").fill(amount); await choose(page, "accountId", "Cash box EUR"); await page.locator("dialog[open] [name=confirmNow]").check(); await button(page, "Save the payment").click();
    await expect.poll(async () => { await page.goto(`${file}?tab=money`); return summary(page).locator("div", { hasText: /^Remaining balance/ }).first().innerText(); }).toContain(left);
  }
  await expect(summary(page)).toContainText("Paid in full"); await expect(summary(page).locator("div", { hasText: /^Total paid/ }).first()).toContainText("EUR 1,800.00"); await expect(summary(page).locator("div", { hasText: /^Of which further payments/ }).first()).toContainText("EUR 1,500.00"); await shot(page, "money-history");
  const rows = main(page).locator("section", { hasText: "Payment history" }).locator("tbody tr"); await expect(rows).toHaveCount(3); await expect(rows.filter({ hasText: "Further payment" })).toHaveCount(2); await expect(rows.first()).toContainText("TEST Accounting");
});
test("4 and 5. accounting, reports, the invoice and the receipts agree", async ({ page }) => {
  await login(page, "Super Admin"); const id = file.split("/").pop();
  await page.goto(`/finance/payments?candidate=${id}`); await expect(main(page).locator("tbody tr")).toHaveCount(3); await page.goto(`/finance/payments?candidate=${id}&advance=1`); await expect(main(page).locator("tbody tr")).toHaveCount(1);
  await page.goto("/finance?currency=EUR"); await expect(main(page)).toContainText("Of which advances"); await expect(main(page)).toContainText("Revenue reports");
  for (const n of ["revenue-months", "revenue-years", "received-by-staff", "by-service"]) { await page.goto(`/finance/reports?name=${n}`); await expect(main(page).locator("tbody tr").first()).toBeVisible(); const r = await page.request.get(`/api/export/${n}?format=xlsx`); expect(r.status(), n).toBe(200); }
  await page.goto(`${file}?tab=money`); await page.getByRole("button", { name: "Invoice", exact: true }).click(); await page.waitForURL(/finance\/invoices\//); page.once("dialog", (d) => d.accept()); await button(page, "Issue").click(); await expect(page.locator("h1")).toContainText(/INV-/);
  await expect(main(page)).toContainText(`TEST ${tag}`); await expect(main(page)).toContainText("EUR 1,800.00"); await expect(main(page).locator("div", { hasText: /^Balance/ }).last()).toContainText("EUR 0.00");
  const pdf = await page.request.get(`/api/pdf/invoice/${page.url().split("/").pop()}`); expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-"); await shot(page, "invoice-paid");
  await page.goto(`${file}?tab=money`); for (const a of await main(page).getByRole("link", { name: "Receipt" }).all()) { const r = await page.request.get((await a.getAttribute("href"))!); expect(r.headers()["content-type"]).toBe("application/pdf"); }
});
test("6. a recruiter who does not handle this person cannot open the money", async ({ page }) => {
  await login(page, "Recruiter"); const r = await page.goto(`${file}?tab=money`); expect(r!.status()).toBe(404);
  await page.context().clearCookies(); await login(page, "HR manager"); await expect(main(page).getByRole("link", { name: "Financial history" })).toHaveCount(0); await page.goto(file); await expect(main(page).getByRole("link", { name: "Financial history" })).toHaveCount(0); await page.goto(`${file}?tab=money`); await expect(main(page)).not.toContainText("EUR 1,800.00");
});
