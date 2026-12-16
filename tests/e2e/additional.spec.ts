// The owner's scenario in the browser: price 2,000 EUR, advance 300, installments 200 and 400, an additional 100, final 1,200.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `A${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
const choose = async (p: Page, name: string, text: string) => { const o = field(p, name).locator("option").filter({ hasText: text }).first(); await field(p, name).selectOption((await o.getAttribute("value"))!); };
const main = (p: Page) => p.locator("main");
const summary = (p: Page) => main(p).locator("section", { hasText: "Customer side (we receive)" }).first();
const fig = (p: Page, label: string) => summary(p).locator("div", { hasText: new RegExp(`^${label}`) }).first();
let file = "";
test.describe.configure({ mode: "serial" });

const pay = async (page: Page, amount: string, type: string) => {
  await page.goto(`${file}?tab=money`); await button(page, /Add payment \/ installment/).click();
  await field(page, "amount").fill(amount); await field(page, "payType").selectOption({ label: type }); await choose(page, "accountId", "Cash box EUR");
  await expect(page.locator("dialog[open] [name=confirmNow]")).toBeChecked(); await field(page, "bankRef").fill(`TEST-${amount}`).catch(() => undefined);
  await button(page, "Save the payment").click(); await expect(page.locator("dialog[open] [role=status]")).toBeVisible(); // the window stays open and says it was saved
};

test("the manager adds the candidate with the price 2,000 and the advance 300", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "phone").fill(`+000 ${Math.floor(Math.random() * 1e9)}`);
  await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract");
  await page.getByText("Money was received now").click(); await page.locator("#pay_amount").fill("300"); await choose(page, "accountId", "Cash box EUR");
  await expect(page.locator("#pay_type")).toHaveValue("ADVANCE");
  const box = main(page).locator("[aria-live=polite]"); await expect(box).toContainText("EUR 2,000.00"); await expect(box).toContainText("EUR 1,700.00");
  await button(page, "Save the candidate").click(); await page.waitForURL(/candidates\/[0-9a-f-]{36}\?tab=money/); file = new URL(page.url()).pathname;
  await expect(fig(page, "Original amount")).toContainText("EUR 2,000.00"); await expect(fig(page, "Total paid")).toContainText("EUR 300.00"); await expect(fig(page, "Remaining balance")).toContainText("EUR 1,700.00");
  await expect(summary(page)).toContainText("Partially paid");
});

test("accounting records two installments: 200 and 400", async ({ page }) => {
  await login(page, "Accounting");
  await pay(page, "200", "Installment"); await pay(page, "400", "Installment");
  await expect.poll(async () => { await page.goto(`${file}?tab=money`); return fig(page, "Remaining balance").innerText(); }).toContain("EUR 1,100.00");
  await expect(main(page).locator("section", { hasText: "Add additional amount" })).toHaveCount(0); // accounting does not set prices
});

test("the manager adds an additional amount of 100; the original price stays 2,000", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=money`);
  await button(page, /Add additional amount/).click(); await field(page, "amount").fill("100"); await field(page, "reason").fill("TEST translation of the diploma");
  await button(page, "Add the additional amount").click(); await expect(page.locator("dialog[open] [role=status]")).toBeVisible(); // the window stays open and says it was saved
  await expect.poll(async () => { await page.goto(`${file}?tab=money`); return fig(page, "Full updated amount").innerText(); }).toContain("EUR 2,100.00");
  await expect(fig(page, "Original amount")).toContainText("EUR 2,000.00"); await expect(fig(page, "Additional amounts")).toContainText("EUR 100.00");
  await expect(fig(page, "Total paid")).toContainText("EUR 900.00"); await expect(fig(page, "Remaining balance")).toContainText("EUR 1,200.00");
  const h = main(page).getByTestId("money-history"); await expect(h).toContainText("TEST translation of the diploma"); await expect(h.locator("tbody tr", { hasText: "Additional amount" })).toContainText("TEST Main Manager");
});

test("the final installment of 1,200: paid 2,100, remaining 0, fully paid", async ({ page }) => {
  await login(page, "Accounting"); await pay(page, "1200", "Installment");
  await expect.poll(async () => { await page.goto(`${file}?tab=money`); return fig(page, "Remaining balance").innerText(); }).toContain("EUR 0.00");
  await expect(fig(page, "Total paid")).toContainText("EUR 2,100.00"); await expect(fig(page, "Full updated amount")).toContainText("EUR 2,100.00"); await expect(summary(page)).toContainText("Fully paid");
  const rows = main(page).getByTestId("payments").locator("tbody tr"); await expect(rows).toHaveCount(4); await expect(rows.filter({ hasText: "Installment" })).toHaveCount(3); await expect(rows.filter({ hasText: "Advance" })).toHaveCount(1);
  await expect(main(page).getByTestId("money-history").locator("tbody tr")).toHaveCount(6); await shot(page, "additional-paid");
});

test("accounting pages, reports, the invoice and the receipts agree", async ({ page }) => {
  await login(page, "Super Admin"); const id = file.split("/").pop();
  await page.goto(`/finance/payments?candidate=${id}`); await expect(main(page).locator("tbody tr")).toHaveCount(4);
  await page.goto("/finance/reports?name=outstanding-in"); await expect(main(page)).toContainText("Additional amounts"); await expect(main(page)).not.toContainText(`TEST ${tag}`);
  await page.goto(`${file}?tab=money`); await page.getByRole("button", { name: "Invoice", exact: true }).click(); await page.waitForURL(/finance\/invoices\//); page.once("dialog", (d) => d.accept()); await button(page, "Issue").click(); await expect(page.locator("h1")).toContainText(/IN[CAE]-/);
  const st = main(page).getByTestId("statement");
  for (const [k, v] of [["Original agreed amount", "EUR 2,000.00"], ["Additional charges", "EUR 100.00"], ["Updated total amount", "EUR 2,100.00"], ["Payments received", "EUR 2,100.00"], ["Remaining balance", "EUR 0.00"]]) await expect(st.locator("div", { hasText: new RegExp(`^${k}`) }).first()).toContainText(v);
  await expect(st.locator("tbody tr")).toHaveCount(4); await shot(page, "additional-invoice");
  const pdf = await page.request.get(`/api/pdf/invoice/${page.url().split("/").pop()}`); expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await page.goto(`${file}?tab=money`); const receipt = main(page).getByRole("link", { name: "Receipt" }).first(); const r = await page.request.get((await receipt.getAttribute("href"))!); expect((await r.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("after signing out and in again, everything is still saved", async ({ browser }) => {
  // A separate sign-in, so signing out does not end the sessions the other tests use.
  const line = readFileSync("PRACTICE_LOGINS.txt", "utf8").split("\n").map((l) => /^(.{20}) (\S+@practice\.test)\s+(\S+)$/.exec(l)).find((m) => m?.[1].trim() === "Super Admin")!;
  const ctx = await browser.newContext(), page = await ctx.newPage();
  const signIn = async () => { await page.goto("/login"); await page.locator("input[name=email]").fill(line[2]); await page.locator("input[name=password]").fill(line[3]); await page.locator("form button").last().click(); await page.waitForURL(/dashboard/); };
  await signIn(); await page.goto(`${file}?tab=money`); await page.reload();
  await expect(fig(page, "Full updated amount")).toContainText("EUR 2,100.00");
  await page.getByRole("button", { name: "Sign out" }).click(); await page.waitForURL(/login/);
  await page.goto(`${file}?tab=money`); await expect(page).toHaveURL(/login/);
  await signIn(); await page.goto(`${file}?tab=money`);
  for (const [k, v] of [["Original amount", "EUR 2,000.00"], ["Additional amounts", "EUR 100.00"], ["Full updated amount", "EUR 2,100.00"], ["Total paid", "EUR 2,100.00"], ["Remaining balance", "EUR 0.00"]]) await expect(fig(page, k)).toContainText(v);
  await expect(summary(page)).toContainText("Fully paid"); await ctx.close();
});

test("a payment is edited and then voided from Payments and transactions; both stay listed and the balance follows", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=money`);
  const pays = main(page).getByTestId("payments"), row = pays.locator("tbody tr", { hasText: "TEST-200" }).first();
  await row.getByRole("button", { name: "Edit" }).click();
  await field(page, "amount").fill("250"); await choose(page, "accountId", "Cash box EUR"); await field(page, "bankRef").fill("TEST-FIX"); await field(page, "reason").fill("TEST wrong amount");
  page.once("dialog", (d) => d.accept()); await button(page, "Save the correction").click();
  await expect(page.locator("dialog[open]")).toHaveCount(0); // saved: the wrong payment is reversed, so its Edit window closes
  await page.goto(`${file}?tab=money`);
  // 200 of the corrected 250 pays the open amount; the extra 50 waits as an advance and is never counted as paid twice
  await expect(fig(page, "Total paid")).toContainText("EUR 2,100.00"); await expect(main(page).getByText("Advance, not used yet")).toBeVisible(); await expect(main(page)).toContainText("EUR 50.00");
  await expect(pays.locator("tbody tr", { hasText: "TEST-200" }).first()).toContainText("Reversed"); // the wrong one stays, marked reversed
  const fixed = pays.locator("tbody tr").filter({ hasText: "TEST-FIX" }).first(); await expect(fixed).toContainText("Confirmed");
  await fixed.getByRole("button", { name: "Void" }).click();
  await page.locator("dialog[open] textarea[name=note]").fill("TEST entered twice"); await page.locator("dialog[open] form button").last().click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.goto(`${file}?tab=money`);
  await expect(fig(page, "Total paid")).toContainText("EUR 1,900.00"); await expect(fig(page, "Remaining balance")).toContainText("EUR 200.00");
  await expect(pays.locator("tbody tr").filter({ hasText: "TEST-FIX" }).first()).toContainText("Reversed");
  await expect(main(page).getByTestId("schedule")).toBeVisible(); await expect(main(page).getByTestId("employer-side")).toBeVisible();
  await shot(page, "finance-tab");
});
