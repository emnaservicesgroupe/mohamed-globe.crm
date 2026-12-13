import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/** The browser tests run only against the practice copy (invented data), never against the real one. */
const text = readFileSync("PRACTICE_LOGINS.txt", "utf8");
const who = new Map(text.split("\n").map((l) => /^(.{20}) (\S+@practice\.test)\s+(\S+)$/.exec(l)).filter((m) => !!m).map((m) => [m[1].trim(), { email: m[2], password: m[3] }]));
export const ROLES = [...who.keys()];
export const LINK = /http:\/\/localhost:3201(\/r\/\S+)/.exec(text)![1];
type Cookies = Awaited<ReturnType<ReturnType<Page["context"]>["cookies"]>>;
/** Sessions are used again by the next run, so that the tests do not look like somebody guessing passwords. */
const KEEP = "data-practice/test-sessions.json", saved = new Map<string, Cookies>(existsSync(KEEP) ? JSON.parse(readFileSync(KEEP, "utf8")) : []);
export async function login(page: Page, role: string) {
  const c = saved.get(role);
  if (c) { await page.context().addCookies(c); await page.goto("/"); if (!page.url().includes("/login")) return; await page.context().clearCookies(); }
  const u = who.get(role)!;
  await page.goto("/login");
  await page.locator("input[name=email]").fill(u.email); await page.locator("input[name=password]").fill(u.password);
  await page.locator("form button").last().click();
  await page.waitForURL((x) => !x.pathname.startsWith("/login"));
  await page.waitForURL(/dashboard|portal/);
  saved.set(role, (await page.context().cookies()).filter((x) => x.name === "gb_session")); writeFileSync(KEEP, JSON.stringify([...saved]), { mode: 0o600 });
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });
