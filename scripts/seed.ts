import { randomInt } from "node:crypto";
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { db, pool, s } from "../src/db";
import { seedCatalogues } from "../src/db/seed-data";
import { hashPassword } from "../src/server/core";

/** Lists (countries, stages, professions…) and the first Super Admin. Contains no people, companies or money. */
const words = "river bridge olive amber cedar harbor lemon marble north ocean pearl quartz silver tulip velvet willow".split(" ");
export const newPassword = () => `${words[randomInt(words.length)]}-${words[randomInt(words.length)]}-${randomInt(100000, 999999)}`;

await seedCatalogues(db);
const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.users).where(eq(s.users.role, "SUPER_ADMIN"));
if (!n) {
  const password = newPassword(), email = "admin@globebridge.local", file = "LOCAL_LOGINS.txt";
  await db.insert(s.users).values({ email, name: "Main Manager", role: "SUPER_ADMIN", passwordHash: await hashPassword(password), mustChangePassword: true });
  const old = existsSync(file) ? readFileSync(file, "utf8") : "";
  writeFileSync(file, `${old}GLOBE BRIDGE CRM - your own copy\nOpen:     http://localhost:3200\nE-mail:   ${email}\nPassword: ${password}\n(The system asks you to choose your own password the first time. Then you can delete this file.)\n\n`, { mode: 0o600 });
  console.log(`First login written to ${file}`);
}
console.log("Lists are ready.");
await pool.end();
