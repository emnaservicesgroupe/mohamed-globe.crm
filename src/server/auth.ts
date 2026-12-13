import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, s } from "@/db";
import { ALL_PERMISSIONS, isStaff, ROLES, type Permission, type Role } from "@/lib/perms";
import { isPos } from "@/lib/money";
import { AppError, audit, checkPasswordRules, clearRate, contextFor, decrypt, encrypt, hashPassword, need, newTotpSecret, notFound, one, randomToken, rateLimit, sha256, verifyPassword, verifyTotp, type Ctx } from "./core";
import { parse } from "./people";

export const COOKIE = "gb_session";
const HOURS = 12;
export async function requestIp() { const h = await headers(); return (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",").pop() ?? "local").trim(); }
const cookieOpts = (expires: Date) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.APP_URL?.startsWith("https://") ?? false, path: "/", expires });

/** The signed-in person, read from the database on every request. */
export const currentCtx = cache(async (): Promise<Ctx | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [r] = await db.select({ u: s.users, x: s.sessions }).from(s.sessions).innerJoin(s.users, eq(s.users.id, s.sessions.userId)).where(and(eq(s.sessions.tokenHash, sha256(token)), gt(s.sessions.expiresAt, new Date()), eq(s.users.status, "ACTIVE")));
  if (!r || r.x.mfaPending) return null;
  return contextFor(r.u, await requestIp());
});
export async function requireUser(): Promise<Ctx> { const c = await currentCtx(); if (!c) redirect("/login"); return c; }
export async function requireStaff(): Promise<Ctx> {
  const c = await requireUser();
  if (!c.staff) redirect("/portal");
  if (c.user.mustChangePassword) redirect("/change-password");
  return c;
}
let dummy: Promise<string> | undefined;
export async function login(email: string, password: string): Promise<"ok" | "mfa"> {
  const ip = await requestIp(), mail = email.trim().toLowerCase();
  await rateLimit(`login-ip:${ip}`, 40, 900);
  await rateLimit(`login:${mail}`, 8, 900);
  const [u] = await db.select().from(s.users).where(eq(sql`lower(${s.users.email})`, mail));
  // Same work and same answer for an unknown address, so nobody can find out who has an account.
  const good = await verifyPassword(password, u?.passwordHash ?? (await (dummy ??= hashPassword(randomToken()))));
  if (!u || !good || u.status !== "ACTIVE") { await audit(db, { label: mail.slice(0, 100), ip }, { action: "LOGIN_FAILED", entity: "user", entityId: u?.id }); throw new AppError("The e-mail or password is not correct", 401); }
  await clearRate(`login:${mail}`);
  const token = randomToken(), expiresAt = new Date(Date.now() + (u.totpEnabled ? 10 * 60e3 : HOURS * 3600e3));
  await db.insert(s.sessions).values({ tokenHash: sha256(token), userId: u.id, mfaPending: u.totpEnabled, ip, userAgent: (await headers()).get("user-agent")?.slice(0, 300), expiresAt });
  (await cookies()).set(COOKIE, token, cookieOpts(expiresAt));
  if (!u.totpEnabled) await signedIn(u, ip);
  return u.totpEnabled ? "mfa" : "ok";
}
async function signedIn(u: typeof s.users.$inferSelect, ip: string) { await db.update(s.users).set({ lastLoginAt: new Date() }).where(eq(s.users.id, u.id)); await audit(db, { label: u.name, user: u, ip } as Ctx, { action: "LOGIN", entity: "user", entityId: u.id }); }
export async function loginCode(code: string) {
  const jar = await cookies(), token = jar.get(COOKIE)?.value ?? "", ip = await requestIp();
  const [r] = await db.select({ u: s.users, x: s.sessions }).from(s.sessions).innerJoin(s.users, eq(s.users.id, s.sessions.userId)).where(and(eq(s.sessions.tokenHash, sha256(token)), gt(s.sessions.expiresAt, new Date()), eq(s.sessions.mfaPending, true), eq(s.users.status, "ACTIVE")));
  if (!r) throw new AppError("Please sign in again", 401);
  await rateLimit(`mfa:${r.u.id}`, 8, 900);
  const step = r.u.totpSecretEnc ? verifyTotp(decrypt(r.u.totpSecretEnc), code, r.u.totpLastStep) : null;
  if (step === null) throw new AppError("The code is not correct", 401);
  const [once] = await db.update(s.users).set({ totpLastStep: step }).where(and(eq(s.users.id, r.u.id), sql`coalesce(${s.users.totpLastStep}, 0) < ${step}`)).returning();
  if (!once) throw new AppError("The code is not correct", 401);
  const fresh = randomToken(), expiresAt = new Date(Date.now() + HOURS * 3600e3);
  await db.update(s.sessions).set({ mfaPending: false, tokenHash: sha256(fresh), expiresAt }).where(eq(s.sessions.id, r.x.id));
  jar.set(COOKIE, fresh, cookieOpts(expiresAt));
  await clearRate(`mfa:${r.u.id}`); await signedIn(r.u, ip);
}
export async function logout() { const jar = await cookies(), t = jar.get(COOKIE)?.value; if (t) await db.delete(s.sessions).where(eq(s.sessions.tokenHash, sha256(t))); jar.delete(COOKIE); }
export async function changePassword(c: Ctx, current: string, next: string) {
  await rateLimit(`pw:${c.user.id}`, 8, 900);
  if (!(await verifyPassword(current, c.user.passwordHash))) throw new AppError("The current password is not correct");
  checkPasswordRules(next);
  if (current === next) throw new AppError("Choose a different password");
  const keep = sha256((await cookies()).get(COOKIE)?.value ?? "");
  await db.update(s.users).set({ passwordHash: await hashPassword(next), mustChangePassword: false }).where(eq(s.users.id, c.user.id));
  await db.delete(s.sessions).where(and(eq(s.sessions.userId, c.user.id), ne(s.sessions.tokenHash, keep)));
  await audit(db, c, { action: "PASSWORD_CHANGED", entity: "user", entityId: c.user.id });
}
export async function startTotp(c: Ctx) {
  if (c.user.totpEnabled) throw new AppError("Two-step sign-in is already on");
  const secret = newTotpSecret();
  await db.update(s.users).set({ totpSecretEnc: encrypt(secret) }).where(eq(s.users.id, c.user.id));
  return { secret, uri: `otpauth://totp/${encodeURIComponent(`Globe Bridge CRM:${c.user.email}`)}?secret=${secret}&issuer=${encodeURIComponent("Globe Bridge CRM")}` };
}
export async function finishTotp(c: Ctx, code: string) {
  await rateLimit(`mfa:${c.user.id}`, 8, 900);
  const step = c.user.totpSecretEnc && !c.user.totpEnabled ? verifyTotp(decrypt(c.user.totpSecretEnc), code, null) : null;
  if (step === null) throw new AppError("The code is not correct");
  await db.update(s.users).set({ totpEnabled: true, totpLastStep: step }).where(eq(s.users.id, c.user.id));
  await audit(db, c, { action: "TWO_STEP_ON", entity: "user", entityId: c.user.id });
}
export async function stopTotp(c: Ctx, password: string) {
  await rateLimit(`pw:${c.user.id}`, 8, 900);
  if (!(await verifyPassword(password, c.user.passwordHash))) throw new AppError("The current password is not correct");
  await db.update(s.users).set({ totpEnabled: false, totpSecretEnc: null, totpLastStep: null }).where(eq(s.users.id, c.user.id));
  await audit(db, c, { action: "TWO_STEP_OFF", entity: "user", entityId: c.user.id });
}

/* ---------- staff and portal accounts ---------- */
const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
export const userInput = z.object({
  name: z.string().trim().min(2, "Enter the name").max(200), email: z.email("The e-mail address is not valid"), phone: opt(z.string().trim().max(40)), role: z.enum(ROLES), locale: z.enum(["en", "ar", "fr", "sq"]).default("en"),
  agencyId: opt(z.uuid()), employerId: opt(z.uuid()), candidateId: opt(z.uuid()), baseSalary: opt(z.string().regex(/^\d{1,10}(\.\d{1,3})?$/)), salaryCurrency: opt(z.enum(["EUR", "ALL", "TND", "USD", "CAD"])),
  permsExtra: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).default([]), permsDenied: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).default([]),
});
export async function saveUser(c: Ctx, raw: unknown, id?: string, password?: string) {
  const i = parse(userInput, raw);
  if (isStaff(i.role)) need(c, "staff.manage"); else if (!c.perms.has("staff.manage")) need(c, "partners.edit", "candidates.archive");
  const link = { AGENCY_USER: i.agencyId, EMPLOYER_USER: i.employerId, CANDIDATE_USER: i.candidateId }[i.role as "AGENCY_USER"];
  if (!isStaff(i.role) && !link) throw new AppError("Choose which agency, employer or candidate this account belongs to");
  if (i.role !== "AGENCY_USER") i.agencyId = null; if (i.role !== "EMPLOYER_USER") i.employerId = null; if (i.role !== "CANDIDATE_USER") i.candidateId = null;
  const [before] = id ? await db.select().from(s.users).where(eq(s.users.id, id)) : [];
  if (id && !before) throw notFound();
  const boss = c.user.role === "SUPER_ADMIN";
  if (!boss && (i.role === "SUPER_ADMIN" || before?.role === "SUPER_ADMIN")) throw new AppError("Only the Super Admin can do this", 403);
  if (!boss && [...i.permsExtra].some((p) => !c.perms.has(p))) throw new AppError("You cannot give a permission that you do not have", 403);
  if (before && !isStaff(before.role as Role) && isStaff(i.role)) need(c, "staff.manage");
  if (id === c.user.id && i.role !== before!.role) throw new AppError("You cannot change your own role");
  if (isPos(i.baseSalary) && !i.salaryCurrency) throw new AppError("Choose the currency of the salary");
  if (!c.perms.has("payroll.manage")) { i.baseSalary = before?.baseSalary ?? null; i.salaryCurrency = before?.salaryCurrency ?? null; }
  if (!id) checkPasswordRules(password ?? "");
  return db.transaction(async (tx) => {
    const { ...v } = i;
    const [u] = id ? await tx.update(s.users).set(v).where(eq(s.users.id, id)).returning() : await tx.insert(s.users).values({ ...v, passwordHash: await hashPassword(password!), mustChangePassword: true }).returning();
    if (before && (before.role !== u.role || before.permsDenied.join() !== u.permsDenied.join())) await tx.delete(s.sessions).where(eq(s.sessions.userId, u.id));
    await audit(tx, c, { action: id ? "USER_CHANGED" : "USER_ADDED", entity: "user", entityId: u.id, summary: `${u.name} (${u.role})`, before: before && { role: before.role, permsExtra: before.permsExtra, permsDenied: before.permsDenied, baseSalary: before.baseSalary }, after: { role: u.role, permsExtra: u.permsExtra, permsDenied: u.permsDenied, baseSalary: u.baseSalary } });
    return u;
  });
}
export async function setUserStatus(c: Ctx, id: string, status: "ACTIVE" | "DISABLED") {
  need(c, "staff.manage");
  const u = one(await db.select().from(s.users).where(eq(s.users.id, id)));
  if (id === c.user.id) throw new AppError("You cannot disable your own account");
  if (u.role === "SUPER_ADMIN" && c.user.role !== "SUPER_ADMIN") throw new AppError("Only the Super Admin can do this", 403);
  await db.transaction(async (tx) => { await tx.update(s.users).set({ status }).where(eq(s.users.id, id)); if (status === "DISABLED") { await tx.delete(s.sessions).where(eq(s.sessions.userId, id)); await tx.update(s.apiTokens).set({ revokedAt: new Date() }).where(eq(s.apiTokens.userId, id)); } await audit(tx, c, { action: `USER_${status}`, entity: "user", entityId: id, summary: u.name }); });
}
export async function resetPassword(c: Ctx, id: string, password: string) {
  need(c, "staff.manage"); checkPasswordRules(password);
  const u = one(await db.select().from(s.users).where(eq(s.users.id, id)));
  if (u.role === "SUPER_ADMIN" && c.user.role !== "SUPER_ADMIN") throw new AppError("Only the Super Admin can do this", 403);
  await db.update(s.users).set({ passwordHash: await hashPassword(password), mustChangePassword: true, totpEnabled: false, totpSecretEnc: null, totpLastStep: null }).where(eq(s.users.id, id));
  await db.delete(s.sessions).where(eq(s.sessions.userId, id));
  await audit(db, c, { action: "PASSWORD_RESET", entity: "user", entityId: id, summary: u.name });
}
export async function saveRolePermissions(c: Ctx, role: Role, list: Permission[]) {
  need(c, "staff.manage");
  if (c.user.role !== "SUPER_ADMIN") throw new AppError("Only the Super Admin can do this", 403);
  if (role === "SUPER_ADMIN" || !isStaff(role)) throw new AppError("These permissions are fixed");
  await db.transaction(async (tx) => {
    const before = (await tx.select().from(s.rolePermissions).where(eq(s.rolePermissions.role, role))).map((r) => r.permission);
    await tx.delete(s.rolePermissions).where(eq(s.rolePermissions.role, role));
    const ok = list.filter((p) => ALL_PERMISSIONS.includes(p));
    if (ok.length) await tx.insert(s.rolePermissions).values(ok.map((permission) => ({ role, permission })));
    await audit(tx, c, { action: "ROLE_CHANGED", entity: "role", entityId: role, before: { permissions: before }, after: { permissions: ok } });
  });
}
