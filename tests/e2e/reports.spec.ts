// The report centre in the browser: ready-made reports, the builder, the real PDF, Excel, saved reports and who may see what.
import { expect, test } from "@playwright/test";
import { login, shot } from "./help";

const tag = `R${Date.now().toString(36).toUpperCase()}`;
test.describe.configure({ mode: "serial" });

test("the manager opens the daily interview schedule; the preview is the PDF; PDF and Excel download", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/dashboard");
  await page.getByTestId("print-report").first().click(); await page.waitForURL(/reports\/run\?m=interviews/);
  await expect(page.locator("h1")).toContainText("Daily interview schedule");
  await expect(page.getByTestId("report-summary")).toContainText("Total interviews");
  const frame = page.locator("iframe[title='Print preview']"); await expect(frame).toBeVisible();
  const pdf = await page.request.get((await frame.getAttribute("src"))!); expect(pdf.headers()["content-type"]).toBe("application/pdf"); expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const xlsx = await page.request.get((await page.getByRole("link", { name: "Excel" }).getAttribute("href"))!); expect(xlsx.status()).toBe(200); expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  await shot(page, "report-interviews");
});

test("the report centre lists every section, and each ready-made report opens", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/reports");
  for (const s of ["candidates", "interviews", "visa", "employers", "accounting", "staff"]) await expect(page.locator(`[data-section=${s}] a`).first()).toBeVisible();
  const links = await page.locator("[data-section] a").evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).getAttribute("href")!));
  expect(links.length).toBeGreaterThan(30);
  for (const href of links) { const r = await page.request.get(href); expect(r.status(), href).toBe(200); }
  await shot(page, "report-centre");
});

test("the builder: filters, columns, grouping, then save and reuse the report", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/reports/run?m=candidates");
  const form = page.getByTestId("report-form");
  await form.locator("select[name=stage]").selectOption(["NEW", "DOCS_REQUIRED"]);
  const on = form.locator("input[name=cols]:checked"); while (await on.count()) await on.first().uncheck();
  for (const c of ["ref", "name", "stage", "staff"]) await form.locator(`input[name=cols][value=${c}]`).check({ force: true });
  await form.locator("select[name=group]").selectOption("stage"); await form.locator("input[name=title]").fill(`TEST ${tag} new files`);
  await form.getByRole("button", { name: "Show the report" }).click(); await page.waitForURL(/group=stage/);
  await expect(page.locator("h1")).toContainText(`TEST ${tag} new files`);
  await expect(page.getByTestId("report-table").locator("thead th")).toHaveText(["Reference", "Full name", "Recruitment status", "Responsible"]);
  const statuses = await page.getByTestId("report-table").locator("tbody tr:not(.bg-sky) td:nth-child(3)").allInnerTexts();
  expect(statuses.every((x) => ["New Candidate", "Documents Required"].includes(x))).toBe(true);
  await shot(page, "report-builder");
  await page.locator("form", { hasText: "Save this report" }).locator("[name=name]").fill(`TEST ${tag} saved`); await page.getByRole("button", { name: "Save this report" }).click();
  await page.waitForURL(/saved=/); await page.goto("/reports");
  const saved = page.locator("li", { hasText: `TEST ${tag} saved` }); await expect(saved).toBeVisible();
  await saved.getByRole("link").click(); await expect(page.locator("h1")).toContainText(`TEST ${tag} new files`);
  await page.goto("/reports"); page.once("dialog", (d) => d.accept()); await page.locator("li", { hasText: `TEST ${tag} saved` }).getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("li", { hasText: `TEST ${tag} saved` })).toHaveCount(0);
});

test("money reports: candidate balances and the company report, separate per currency", async ({ page }) => {
  await login(page, "Accounting"); await page.goto("/reports");
  await page.locator("[data-section=accounting] a", { hasText: "Candidate outstanding balances" }).click();
  await expect(page.getByTestId("report-table").locator("thead th").first()).toHaveText("Candidate");
  await page.goto("/reports/run?m=company-finance&period=month"); await expect(page.getByTestId("report-table")).toContainText("EUR");
});

test("a recruiter gets candidate and interview reports, never money or staff reports", async ({ page }) => {
  await login(page, "Recruiter"); await page.goto("/reports");
  await expect(page.locator("[data-section=candidates]")).toBeVisible(); await expect(page.locator("[data-section=accounting]")).toHaveCount(0); await expect(page.locator("[data-section=staff]")).toHaveCount(0);
  for (const m of ["company-finance", "candidate-money", "staff-performance", "money-in"]) { const r = await page.request.get(`/api/report?m=${m}&format=pdf`); expect(r.status(), m).not.toBe(200); }
  const xl = await page.request.get("/api/report?m=candidates&format=xlsx"); expect(xl.status()).not.toBe(200); // no Excel without the export permission
  const pdf = await page.request.get("/api/report?m=candidates&format=pdf"); expect(pdf.status()).toBe(200);
});
