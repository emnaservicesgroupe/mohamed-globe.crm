import { asc, eq } from "drizzle-orm";
import { db, s } from "@/db";
import type { Locale, T } from "@/i18n/core";
import { ROLES } from "@/lib/perms";
import { can, type Ctx } from "./core";
import { options } from "./lists";
import { fullName } from "./people";
export async function userLists(c: Ctx, t: T, l: Locale) {
  const [o, ks, rp] = await Promise.all([options(t, l), db.select().from(s.candidates).where(eq(s.candidates.status, "ACTIVE")).orderBy(asc(s.candidates.firstName)).limit(3000), db.select().from(s.rolePermissions)]), rolePerms: Record<string, string[]> = {};
  for (const r of rp) (rolePerms[r.role] ??= []).push(r.permission);
  return { roles: ROLES.filter((r) => r !== "SUPER_ADMIN" || c.user.role === "SUPER_ADMIN") as string[], agencies: o.agencies, employers: o.employers, candidates: ks.map((k) => ({ v: k.id, l: `${fullName(k)} · ${k.ref}` })), currencies: o.currencies, salary: can(c, "payroll.manage"), rolePerms };
}
