import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, s } from "@/db";
import { seedCatalogues } from "@/db/seed-data";
import type { Role } from "@/lib/perms";
import { contextFor, type Ctx } from "@/server/core";

export const key = () => randomUUID();
let seeded = false;
export async function user(role: Role, extra: Partial<typeof s.users.$inferInsert> = {}): Promise<Ctx> {
  if (!seeded) { await seedCatalogues(db); seeded = true; }
  const [u] = await db.insert(s.users).values({ email: `${role.toLowerCase()}-${randomUUID()}@example.test`, name: `Test ${role}`, passwordHash: "x", role, ...extra }).returning();
  return contextFor(u);
}
export async function account(currency: "EUR" | "ALL" | "TND" | "USD" | "CAD" = "EUR") {
  const [a] = await db.select().from(s.accounts).where(and(eq(s.accounts.currency, currency))).limit(1);
  return a.id;
}
export async function fails(p: Promise<unknown>, re: RegExp) {
  const e = await p.then(() => null, (x) => x);
  if (!e) throw new Error(`Expected a refusal matching ${re}, but it was accepted`);
  const text = [e.code, e.message, e.cause?.message].join(" ");
  if (!re.test(text)) throw new Error(`Expected ${re}, got: ${text}`);
}
