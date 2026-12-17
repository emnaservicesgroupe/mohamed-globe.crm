// The I-Form tab: staff fill the answers the profile does not hold, add a passport photo, and download the filled form.
import { expect, test, type Page } from "@playwright/test";
import { login, shot } from "./help";

const tag = `F${Date.now().toString(36).toUpperCase()}`;
const field = (p: Page, name: string) => p.locator(`main form [name=${name}]:visible`);
// A real 1 × 1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let file = "";
test.describe.configure({ mode: "serial" });

test("staff fill the I-Form answers and see what is still missing", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto("/candidates/new");
  await field(page, "firstName").first().fill("TEST"); await field(page, "lastName").first().fill(tag); await field(page, "phone").first().fill(`+355 69 ${String(Date.now()).slice(-7)}`);
  await page.locator("main form button").filter({ hasText: "Save the candidate" }).click(); await page.waitForURL(/candidates\/[0-9a-f-]{36}/); file = new URL(page.url()).pathname;
  await page.goto(`${file}?tab=iform`);
  const box = page.getByTestId("iform");
  await expect(box).toContainText("Still missing"); await expect(box).toContainText("Father's name"); await expect(box).toContainText("No photo yet");
  await field(page, "previousStays").fill("No"); await field(page, "albaniaEntries").fill("0");
  await field(page, "hadVisas").selectOption("1"); await field(page, "visaRefused").selectOption("0");
  await field(page, "visaCountry").first().selectOption("IT"); await field(page, "visaIssued").first().fill("2024-03-01"); await field(page, "visaExpires").first().fill("2024-06-01");
  await page.getByRole("button", { name: "+ Add a visa" }).click();
  await field(page, "visaCountry").nth(1).selectOption("FR"); await field(page, "visaIssued").nth(1).fill("2025-01-10"); await field(page, "visaExpires").nth(1).fill("2025-02-10");
  await field(page, "childrenInCare").selectOption("1"); await field(page, "underageChildren").fill("1");
  await page.getByRole("button", { name: "+ Add a child" }).click();
  await field(page, "kidLast").fill(tag); await field(page, "kidFirst").fill("TEST Sara"); await field(page, "kidBirth").fill("2016-05-04"); await field(page, "kidGender").selectOption("FEMALE");
  await field(page, "spouseFirstName").fill("TEST Amina"); await field(page, "spouseLastName").fill(tag);
  await page.locator("main form button").filter({ hasText: /^Save$/ }).click();
  await expect(box.locator("[role=status]")).toBeVisible();
  await page.reload();
  await expect(field(page, "visaCountry")).toHaveCount(2); await expect(field(page, "kidFirst")).toHaveValue("TEST Sara");
  const missing = box.locator("section", { hasText: "Still missing" });
  await expect(missing).toContainText("Father's name"); await expect(missing).not.toContainText("Spouse's first name"); await expect(missing).not.toContainText("Previous stays in Albania?");
  await shot(page, "iform-tab");
});

test("the downloaded I-Form carries the passport photo", async ({ page }) => {
  await login(page, "Super Admin"); await page.goto(`${file}?tab=documents`);
  await page.locator("main .bg-sky select").first().selectOption("PASSPORT_PHOTO");
  await page.locator("main .bg-sky input[type=file]").first().setInputFiles({ name: "passport-photo.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator("main")).toContainText("passport-photo.png");
  await page.goto(`${file}?tab=iform`);
  await expect(page.getByTestId("iform")).toContainText("The passport-size photo is printed on the form.");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the I-Form (PDF)" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^I-Form GB-\d{4}-\d+\.pdf$/);
  const pdf = await (await page.request.get(`/api/pdf/iform${file.replace("/candidates", "")}?download`)).body();
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-"); expect(pdf.includes(Buffer.from("/Subtype /Image"))).toBe(true);
});

test("reception cannot download the form", async ({ page }) => {
  await login(page, "Reception");
  const r = await page.request.get(`/api/pdf/iform${file.replace("/candidates", "")}`);
  expect(r.status()).toBe(403);
});
