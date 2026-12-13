// Every role signs in with a real browser and opens every page that its own screens link to.
import { expect, test } from "@playwright/test";
import { login, ROLES, shot } from "./help";

for (const role of ROLES) test(`${role}: every linked page opens without an error`, async ({ page }) => {
  test.setTimeout(400_000);
  const bad: string[] = [], seen = new Set<string>(), shapes = new Map<string, number>();
  let at = "";
  page.on("pageerror", (e) => bad.push(`${at}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") bad.push(`${at}: console ${m.text().slice(0, 300)}`); });
  await login(page, role);
  const todo = [new URL(page.url()).pathname];
  while (todo.length) {
    at = todo.shift()!;
    const r = await page.goto(at), text = await page.locator("body").innerText();
    if (!r || r.status() >= 400) bad.push(`${at}: HTTP ${r?.status()}`);
    if (/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/.test(text)) bad.push(`${at}: broken text "${text.match(/.{0,40}(undefined|NaN|\[object Object\]|Invalid Date).{0,20}/)?.[0]}"`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 1) bad.push(`${at}: ${wide}px wider than the screen`);
    const shape = at.replace(/[0-9a-f-]{36}/g, "ID").replace(/=.*/, "=").replace(/\W+/g, "_");
    if (role === "Super Admin" && !shapes.has(shape)) await shot(page, `desktop${shape}`);
    for (const h of await page.locator("a[href^='/'], a[href^='?']").evaluateAll((l) => l.map((x) => { const u = new URL((x as HTMLAnchorElement).href); return u.pathname + u.search; }))) {
      if (seen.has(h) || /^\/(api|r)\//.test(h)) continue;
      const k = h.replace(/[0-9a-f-]{36}/g, "ID").replace(/(q|ids|from|to|page|month)=[^&]*/g, "$1="), n = shapes.get(k) ?? 0;
      if (n >= 3) continue; // three examples of the same kind of page are enough
      seen.add(h); shapes.set(k, n + 1); todo.push(h);
    }
  }
  console.log(`${role}: ${seen.size} pages`);
  expect(bad).toEqual([]);
});
