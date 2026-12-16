// Staff asks for the missing documents; the candidate sends them on the personal page; staff accepts them.
// Also: a procedure paper (contract) waits for review, and the videos box is there.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `Q${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible, dialog[open] [name=${name}]:visible`).first();
const pdf = (n: string) => ({ name: `${n}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${tag} ${n} ${Math.random()}\n%%EOF\n`) });
/** The newest e-mail the practice copy saved instead of sending; the personal link is inside. */
const lastLink = () => {
  const dir = path.resolve("data/outbox"), f = readdirSync(dir).map((x) => path.join(dir, x)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const text = readFileSync(f, "utf8").replace(/=\r?\n/g, "");
  return /\/u\/([\w-]{40,50})/.exec(text)![1];
};
test.describe.configure({ mode: "serial" });
let file = "";

test("staff asks by e-mail, the candidate uploads, staff accepts", async ({ page, browser }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "email").fill(`${tag.toLowerCase()}@example.test`);
  await page.locator("main form button").filter({ hasText: "Save the candidate" }).click(); await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname;
  await page.goto(file); const main = page.locator("main");
  await main.getByRole("button", { name: "Ask the candidate" }).click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByRole("checkbox", { name: /^Passport( Missing)?$/ })).toBeChecked(); await expect(dlg.getByRole("checkbox", { name: /Birth certificate/ })).not.toBeChecked();
  await dlg.getByRole("textbox", { name: "Personal note (optional)" }).fill("TEST note");
  await shot(page, "ask-dialog");
  await dlg.getByRole("button", { name: "Send the e-mail" }).click();
  await expect(dlg.getByText(/outbox|was sent/)).toBeVisible();
  const token = lastLink();

  // the candidate: no account, own page
  const cand = await (await browser.newContext()).newPage();
  await cand.goto(`/u/${token}`); await expect(cand.getByText("Hello TEST,")).toBeVisible(); await expect(cand.getByText("TEST note")).toBeVisible();
  const row = cand.locator("li", { hasText: "Passport" }).first();
  await row.locator("input[type=file]").setInputFiles(pdf("passport")); await expect(row.getByText(/Waiting for review|Pending/i)).toBeVisible();
  await shot(cand, "candidate-upload");
  await cand.goto("/u/" + "x".repeat(43)); await expect(cand.getByText(/does not work any more/)).toBeVisible();

  // staff: the file is there, waiting; accept it
  await page.goto(file); const pass = main.locator("li", { hasText: "Passport" }).first();
  await expect(pass).toContainText("Waiting for review");
  await expect(pass.getByRole("link", { name: "Passport" })).toHaveAttribute("href", /\/api\/files\//);
  await pass.getByRole("button", { name: "Accept" }).click(); await expect(main.locator("li", { hasText: "Passport" }).first()).toContainText("Accepted");
  await page.goto(`${file}?tab=messages`); await expect(main.getByText("Documents we still need from you").first()).toBeVisible(); await expect(main.getByText(token)).toHaveCount(0);
});

test("a procedure paper waits for review, a refused one says why; videos have their place", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(file); const main = page.locator("main");
  const contract = main.locator("li", { hasText: "Employment contract" }).first();
  await contract.locator("input[type=file]").setInputFiles(pdf("contract")); await expect(main.locator("li", { hasText: "Employment contract" }).first()).toContainText("Waiting for review");
  const c2 = main.locator("li", { hasText: "Employment contract" }).first();
  await c2.getByRole("button", { name: "Refuse" }).click(); await page.locator("dialog[open] textarea, dialog[open] input[type=text]").first().fill("TEST wrong page");
  await page.locator("dialog[open]").getByRole("button").filter({ hasText: /Refuse|Confirm|OK|Save/ }).last().click();
  await expect(main.locator("li", { hasText: "Employment contract" }).first()).toContainText("TEST wrong page");
  await expect(main.getByRole("heading", { name: "Videos" }).or(main.getByText("Videos", { exact: true })).first()).toBeVisible();
  await expect(main.getByText("No video yet").first()).toBeVisible();
  await shot(page, "candidate-docs");
});

test("staff who may not send messages do not see the button", async ({ page }) => {
  await login(page, "Accounting"); await page.goto(file);
  await expect(page.locator("main").getByRole("button", { name: "Ask the candidate" })).toHaveCount(0);
});
