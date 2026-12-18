// The Videos and Visa tabs of the candidate page.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `V${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible`).first();
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftypisom video ${tag}`)]);
let file = "";
test.describe.configure({ mode: "serial" });

test("the visa is uploaded once and the application moves to Visa Approved", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").fill("TEST"); await field(page, "lastName").fill(tag); await field(page, "phone").fill(`+355 68 ${String(Date.now()).slice(-7)}`);
  await field(page, "destination").selectOption("AL");
  await page.locator("main form button").filter({ hasText: "Save the candidate" }).click(); await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname;
  await page.goto(`${file}?tab=visa`);
  const box = page.getByTestId("visa");
  await expect(box).toContainText("No visa recorded yet.");
  await page.locator("#visa-file").setInputFiles({ name: "visa.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${tag}`) });
  await field(page, "number").fill(`AL-${tag}`); await field(page, "issuedOn").fill("2026-11-01"); await field(page, "expiresOn").fill("2027-11-01");
  await page.getByRole("button", { name: "Save the visa" }).click();
  await expect(box.locator("[role=status]")).toContainText("Visa Approved");
  await page.reload();
  await expect(box).toContainText(`AL-${tag}`); await expect(box).toContainText("visa.pdf"); await expect(box).toContainText("days left");
  await expect(box.getByText("Visa Approved").first()).toBeVisible();
  await shot(page, "visa-tab");
});

test("all the candidate's videos are in the Videos tab", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=videos`);
  const box = page.getByTestId("videos");
  await expect(box).toContainText("No video yet");
  await box.locator("input[type=file]").first().setInputFiles({ name: "intro.mp4", mimeType: "video/mp4", buffer: MP4 });
  await expect(box.locator("video")).toHaveCount(1);
  await expect(box).toContainText("intro.mp4");
  await shot(page, "videos-tab");
});
