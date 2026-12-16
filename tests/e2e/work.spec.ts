// Real work, done with the mouse and keyboard in Chrome, in the practice copy.
import { expect, test, type Page } from "@playwright/test";
import { LINK, login, shot } from "./help";

const tag = Date.now().toString(36).toUpperCase(), person = `TEST ${tag}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
/** Chooses the line of a list that contains this text. */
const choose = async (p: Page, name: string, text: string) => { const o = field(p, name).locator("option").filter({ hasText: text }).first(); await field(p, name).selectOption((await o.getAttribute("value"))!); };
let file = "";
test.describe.configure({ mode: "serial" });

test("a recruiter adds a candidate with a photo and an application; the price comes by itself", async ({ page }) => {
  await login(page, "Recruiter"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "nationality").selectOption("TN"); await field(page, "phone").fill(`+000 ${Math.floor(Math.random() * 1e9)}`);
  await field(page, "mainProfessionId").selectOption({ label: "Cook" }); await page.locator("[name=shareConsent]").check(); await button(page, "Save the candidate").click();
  await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname;
  await page.locator("main input[type=file]").first().setInputFiles("assets/practice/person-2.jpg"); await expect(page.getByText("person-2.jpg")).toBeVisible();
  await page.goto(`${file}?tab=applications`); await button(page, "New application").click(); await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract");
  await expect(page.locator("dialog [name^=plan_], dialog [name=amount]")).toHaveCount(0); // no box to type a price
  await button(page, "Create the application").click(); await expect(page.locator("main").getByText("New Candidate").first()).toBeVisible();
  await page.goto(`${file}?tab=money`); await expect(page.locator("main")).toContainText("EUR 2,000.00"); await expect(page.locator("main")).not.toContainText("Purchase price");
});
test("the recruiter records 500 by pressing Save twice: one payment, and it waits", async ({ page }) => {
  await login(page, "Recruiter"); await page.goto(`${file}?tab=money`); await button(page, /Add payment \/ installment/).click();
  await field(page, "amount").fill("500"); await choose(page, "accountId", "Cash box EUR"); await button(page, "Save the payment").dblclick();
  await expect(page.getByText(/waits for confirmation/).first()).toBeVisible(); await page.goto(`${file}?tab=money`);
  await expect(page.locator("main").getByTestId("payments").getByText("Waiting for confirmation")).toHaveCount(1); await expect(page.locator("main tbody tr").first()).toContainText("EUR 2,000.00"); expect(await page.getByRole("button", { name: "Confirm" }).count()).toBe(0);
});
test("accounting confirms; the rest is paid; the file becomes Paid in full; the receipt opens", async ({ page }) => {
  await login(page, "Accounting"); await page.goto(`/finance/payments?status=PENDING&q=${tag}`); await button(page, "Confirm").click(); await expect(page.getByText("No payments for this choice.")).toBeVisible();
  await page.goto(`${file}?tab=money`); await expect(page.locator("main tbody tr").first()).toContainText("EUR 1,500.00"); await expect(page.locator("main tbody tr").first()).toContainText("Partially paid");
  await button(page, /Add payment \/ installment/).click(); await expect(field(page, "amount")).toHaveValue("1500"); await choose(page, "accountId", "Cash box EUR"); await page.locator("dialog [name=confirmNow]").check(); await button(page, "Save the payment").click();
  await expect(page.locator("main").getByText("Paid in full").first()).toBeVisible(); await page.goto(`${file}?tab=money`); await expect(page.locator("main tbody tr").first()).toContainText("EUR 0.00"); await shot(page, "flow-money");
  const href = await page.getByRole("link", { name: "Receipt" }).first().getAttribute("href"), r = await page.request.get(href!); expect(r.headers()["content-type"]).toBe("application/pdf"); expect((await r.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
test("the manager makes and issues an invoice, and the PDF exists in four languages", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=money`); await button(page, "Invoice").click(); await page.waitForURL(/finance\/invoices\//); page.once("dialog", (d) => d.accept()); await button(page, "Issue").click(); await expect(page.locator("h1")).toContainText(/IN[CAE]-\d{4}-\d{5}/);
  const id = page.url().split("/").pop(); for (const l of ["en", "ar", "fr", "sq"]) { const r = await page.request.get(`/api/pdf/invoice/${id}?lang=${l}`); expect(r.status()).toBe(200); expect((await r.body()).length).toBeGreaterThan(5000); }
  for (const u of ["/api/export/candidates", "/api/export/payments", "/api/export/profit-loss", "/api/export/cash?format=pdf", "/api/export/audit?format=csv"]) { const r = await page.request.get(u); expect(r.status(), u).toBe(200); expect((await r.body()).length, u).toBeGreaterThan(50); }
});
test("photo approval, employer link, and the employer answers on a phone", async ({ page, browser }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=documents`); await button(page, "Approve").click(); await expect(page.locator("main").getByText("Approved").first()).toBeVisible();
  await page.goto(`/sharing/new?ids=${file.split("/").pop()}`); await field(page, "title").fill(`TEST link ${tag}`); await field(page, "employerId").selectOption({ label: "TEST Hotel Roma" }); await field(page, "password").fill("olive-77"); await button(page, "Create the private link").click(); await page.waitForURL(/sharing\/[0-9a-f-]{36}/);
  const url = (await page.locator("code").first().innerText()).trim(), phone = await browser.newContext({ viewport: { width: 375, height: 812 } }), p = await phone.newPage(), r = await p.goto(url); expect(r!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(p.locator("body")).not.toContainText(tag); await p.locator("[name=password]").fill("wrong-99"); await p.getByRole("button", { name: "Open" }).click(); await expect(p.getByText("The password is not correct")).toBeVisible(); await p.locator("[name=password]").fill("olive-77"); await p.getByRole("button", { name: "Open" }).click();
  await expect(p.locator("#reviewer")).toBeVisible(); await expect(p.locator("body")).not.toContainText("+000"); await expect(p.locator("body")).not.toContainText("EUR"); await p.locator("#reviewer").fill("TEST Giulia"); await p.getByRole("button", { name: "Approve", exact: true }).click(); await expect(p.getByText("Approved")).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await shot(p, "employer-phone");
  await page.goto("/sharing/reviews"); await expect(page.locator("main")).toContainText(person); await page.goto("/sharing"); await page.getByRole("link", { name: `TEST link ${tag}` }).click(); page.once("dialog", (d) => d.accept()); await button(page, "Stop the link").click(); await expect(page.getByText("Stopped").first()).toBeVisible();
  await p.goto(url); await expect(p.getByText(/does not work any more/)).toBeVisible(); await phone.close();
});
test("the video plays in the employer's browser, without a download", async ({ page }) => {
  await page.goto(LINK); await page.getByRole("button", { name: /Introduction video/ }).first().click(); const v = page.locator("dialog video"); await expect.poll(() => v.evaluate((x: HTMLVideoElement) => x.readyState >= 2 && x.currentTime > 0.2)).toBe(true);
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0); await page.keyboard.press("Escape"); await shot(page, "employer-desktop");
});
test("an agency sends a candidate, staff accept it, and the agency follows it", async ({ page }) => {
  await login(page, "Agency account"); await page.goto("/portal/candidates/new"); await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(`Agency ${tag}`); await field(page, "phone").fill(`+000 ${Math.floor(Math.random() * 1e9)}`); await field(page, "destination").selectOption("IT"); await choose(page, "serviceId", "TEST Italy work contract");
  await expect(page.locator("[name=assignedTo], [name=notes], [name=recruiterId]")).toHaveCount(0); await button(page, "Send the candidate").click(); await page.waitForURL(/portal\/candidates\/[0-9a-f-]{36}/); await expect(page.getByText("Waiting for review").first()).toBeVisible(); await expect(page.locator("main")).toContainText("EUR 1,600.00"); // the agency's own agreed price
  await shot(page, "portal-agency"); const id = page.url().split("/").pop(); await page.context().clearCookies(); await login(page, "Super Admin"); await page.goto(`/candidates/${id}`); await button(page, "I checked it: accept").click(); await expect(button(page, "I checked it: accept")).toHaveCount(0);
  await page.context().clearCookies(); await login(page, "Agency account"); await page.goto(`/portal/candidates/${id}`); await expect(page.getByText("Accepted").first()).toBeVisible();
});
test("closed doors: every account is refused where it does not belong", async ({ page, request }) => {
  expect((await request.get("/api/export/candidates")).status()).toBe(401); expect((await request.get("/candidates", { maxRedirects: 0 })).status()).toBe(307);
  await login(page, "Recruiter"); for (const u of ["/finance", "/finance/reports", "/finance/prices", "/finance/payroll", "/staff", "/settings", "/activity", "/sharing", "/messages/new", "/finance/invoices"]) expect((await page.goto(u))!.status(), u).toBe(404);
  expect((await page.request.get("/api/export/candidates")).status()).toBe(403);
  for (const role of ["Agency account", "Employer account", "Candidate account"]) { await page.context().clearCookies(); await login(page, role); for (const u of ["/candidates", "/finance", "/settings", file]) { await page.goto(u); expect(new URL(page.url()).pathname, `${role} ${u}`).toMatch(/^\/portal/); } expect((await page.request.get("/api/export/payments")).status()).toBe(403); }
  expect((await page.goto(`/portal${file}`))!.status()).toBe(404);
});
test("the other currencies and languages: Arabic runs right to left, and phones never scroll sideways", async ({ page }) => {
  test.setTimeout(240_000); await login(page, "Super Admin"); const bad: string[] = [], pages = ["/dashboard", "/candidates", "/candidates?view=cards", file, `${file}?tab=applications`, `${file}?tab=money`, "/candidates/new", "/applications", "/files", "/calendar", "/partners/employers", "/jobs", "/sharing", "/sharing/reviews", "/finance", "/finance/payments", "/finance/invoices", "/finance/expenses", "/finance/prices", "/finance/payroll", "/finance/reports", "/messages", "/messages/new", "/staff", "/staff/new", "/staff/roles", "/attendance", "/activity", "/settings", "/settings?tab=ai", "/settings?tab=lists", "/profile", "/notifications"];
  try {
    for (const l of ["ar", "fr", "sq", "en"]) {
      await page.setViewportSize({ width: 1360, height: 850 }); await page.goto("/dashboard"); await page.locator("header select").selectOption(l); await expect(page.locator("html")).toHaveAttribute("lang", l); await expect(page.locator("html")).toHaveAttribute("dir", l === "ar" ? "rtl" : "ltr");
      if (l !== "en") await shot(page, `lang-${l}`);
      await page.setViewportSize({ width: 375, height: 812 });
      for (const u of pages) { await page.goto(u); const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (w > 0) bad.push(`${l} ${u}: ${w}px too wide`); if (l === "ar" && ["/candidates", "/finance", file].includes(u)) await shot(page, `phone-ar${u.replace(/\W+/g, "_").slice(0, 20)}`); if (l === "en" && u === file) await shot(page, "phone-en-file"); }
    }
  } finally { await page.setViewportSize({ width: 1360, height: 850 }); await page.goto("/dashboard"); await page.locator("header select").selectOption("en"); await expect(page.locator("html")).toHaveAttribute("lang", "en"); }
  expect(bad).toEqual([]);
});
