import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db, s, type Q } from "@/db";
import { ALL_PERMISSIONS, isStaff, type Permission, type Role } from "@/lib/perms";

/** An error the person may read. `code` is an English sentence that the screens translate. */
export class AppError extends Error {
  constructor(public code: string, public status = 400, public vars?: Record<string, string>) { super(code); }
}
export const notFound = () => new AppError("Not found", 404);
export const forbidden = () => new AppError("You do not have permission to do this", 403);

export type User = typeof s.users.$inferSelect;
export type Ctx = { user: User; perms: ReadonlySet<Permission>; staff: boolean; ip?: string; label: string };
export const can = (c: Ctx, p: Permission) => c.perms.has(p);
export function need(c: Ctx, ...p: Permission[]) { if (!c.staff || !p.every((x) => c.perms.has(x))) throw forbidden(); }
export function needAny(c: Ctx, ...p: Permission[]) { if (!c.staff || !p.some((x) => c.perms.has(x))) throw forbidden(); }

export async function contextFor(user: User, ip?: string, q: Q = db): Promise<Ctx> {
  let perms: Permission[];
  if (user.role === "SUPER_ADMIN") perms = ALL_PERMISSIONS;
  else if (!isStaff(user.role as Role)) perms = [];
  else {
    const rows = await q.select({ p: s.rolePermissions.permission }).from(s.rolePermissions).where(eq(s.rolePermissions.role, user.role));
    const set = new Set([...rows.map((r) => r.p), ...user.permsExtra]);
    user.permsDenied.forEach((p) => set.delete(p));
    perms = ALL_PERMISSIONS.filter((p) => set.has(p));
  }
  return { user, perms: new Set(perms), staff: isStaff(user.role as Role), ip, label: user.name };
}

/* ---------- audit, numbers, notifications ---------- */
const HIDDEN = /password|secret|token|totp|passportno|passportnorm|unsub/i;
const clean = (v: unknown) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !HIDDEN.test(k.replace(/_/g, "")))) : v);
type AuditInput = { action: string; entity: string; entityId?: string | null; summary?: string; before?: unknown; after?: unknown };
export async function audit(q: Q, c: Pick<Ctx, "user" | "label" | "ip"> | { label: string; ip?: string; user?: undefined }, a: AuditInput) {
  await q.insert(s.auditLogs).values({ actorId: c.user?.id ?? null, actorLabel: c.label, ip: c.ip, action: a.action, entity: a.entity, entityId: a.entityId ?? null, summary: a.summary ?? "", before: clean(a.before) ?? null, after: clean(a.after) ?? null });
}
/** Only what changed, for a readable history. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) { b[k] = before[k] ?? null; a[k] = after[k] ?? null; }
  return { before: b, after: a, changed: Object.keys(a) };
}
export async function nextNumber(q: Q, prefix: string, withYear = true): Promise<string> {
  const year = new Date().getFullYear(), key = withYear ? `${prefix}-${year}` : prefix;
  const [r] = await q.insert(s.counters).values({ key, value: 1 }).onConflictDoUpdate({ target: s.counters.key, set: { value: sql`${s.counters.value} + 1` } }).returning();
  return `${key}-${String(r.value).padStart(5, "0")}`;
}
export async function notify(q: Q, userIds: (string | null | undefined)[], title: string, href: string, vars?: Record<string, string>) {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (ids.length) await q.insert(s.notifications).values(ids.map((userId) => ({ userId, title, href, vars })));
}
export async function usersWith(q: Q, permission: Permission): Promise<string[]> {
  const rows = await q.select({ id: s.users.id, role: s.users.role, extra: s.users.permsExtra, denied: s.users.permsDenied }).from(s.users).where(eq(s.users.status, "ACTIVE"));
  const roles = new Set((await q.select().from(s.rolePermissions).where(eq(s.rolePermissions.permission, permission))).map((r) => r.role));
  return rows.filter((u) => u.role === "SUPER_ADMIN" || (isStaff(u.role as Role) && !u.denied.includes(permission) && (roles.has(u.role) || u.extra.includes(permission)))).map((u) => u.id);
}
/** Today in Tirana, as YYYY-MM-DD. */
export const today = (tz = "Europe/Tirane") => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

/* ---------- secrets ---------- */
function key(): Buffer {
  const k = process.env.APP_SECRET;
  if (!k || k.length < 32) throw new Error("APP_SECRET is missing (at least 32 characters). See .env.example");
  return createHash("sha256").update(k).digest();
}
export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export function encrypt(plain: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function decrypt(enc: string): string {
  const b = Buffer.from(enc, "base64"), d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
const N = 1 << 15;
const scryptP = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 64, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) { const salt = randomBytes(16); return `scrypt$${salt.toString("base64")}$${(await scryptP(pw, salt)).toString("base64")}`; }
export async function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  const want = Buffer.from(hash ?? "", "base64"), got = await scryptP(pw, Buffer.from(salt ?? "", "base64"));
  return want.length === got.length && timingSafeEqual(want, got);
}
export function checkPasswordRules(pw: string) {
  if (pw.length < 10 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) throw new AppError("The password needs at least 10 characters with letters and numbers");
}
export const safeEqual = (a: string, b: string) => { const x = Buffer.from(sha256(a)), y = Buffer.from(sha256(b)); return timingSafeEqual(x, y); };

/* ---------- two-factor codes (RFC 6238) ---------- */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newTotpSecret() { return [...randomBytes(32)].map((b) => B32[b & 31]).join(""); }
function totp(secret: string, step: number) {
  let bits = ""; for (const ch of secret) bits += B32.indexOf(ch).toString(2).padStart(5, "0");
  const k = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", k).update(m).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Returns the accepted time step (so a code cannot be used twice) or null. */
export function verifyTotp(secret: string, code: string, lastStep: number | null, now = Date.now()): number | null {
  const step = Math.floor(now / 30000);
  for (const st of [step, step - 1, step + 1]) if (st > (lastStep ?? -1) && safeEqual(totp(secret, st), code.trim())) return st;
  return null;
}
export const totpCodeForTest = (secret: string, now = Date.now()) => totp(secret, Math.floor(now / 30000));

/* ---------- rate limit (kept in the database, survives restarts) ---------- */
export async function rateLimit(rawKey: string, max: number, seconds: number) {
  const k = sha256(rawKey).slice(0, 40), since = new Date(Date.now() - seconds * 1000);
  await db.delete(s.rateEvents).where(sql`${s.rateEvents.at} < now() - interval '2 days'`);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.rateEvents).where(and(eq(s.rateEvents.key, k), gt(s.rateEvents.at, since)));
  if (n >= max) throw new AppError("Too many attempts. Please wait a few minutes and try again", 429);
  await db.insert(s.rateEvents).values({ key: k });
}
export async function clearRate(rawKey: string) { await db.delete(s.rateEvents).where(eq(s.rateEvents.key, sha256(rawKey).slice(0, 40))); }

/* ---------- settings ---------- */
export const COMPANY_DEFAULT = { name: "Globe Bridge Solutions SHPK", address: "Tirana, Albania", email: "info@globebridgesolutions.cloud", phone: "", website: "globebridgesolutions.cloud", taxId: "", taxLabel: "", taxRate: "", currency: "EUR" };
export type CompanySettings = typeof COMPANY_DEFAULT;
export async function getSetting<T>(k: string, fallback: T, q: Q = db): Promise<T> {
  const [r] = await q.select({ v: s.settings.value }).from(s.settings).where(eq(s.settings.key, k));
  return r?.v ? ({ ...fallback, ...(r.v as object) } as T) : fallback;
}
export async function getSecret(k: string): Promise<string | null> {
  const [r] = await db.select({ e: s.settings.secretEnc }).from(s.settings).where(eq(s.settings.key, k));
  return r?.e ? decrypt(r.e) : null;
}
export async function saveSetting(c: Ctx, k: string, value: unknown, secret?: string | null) {
  need(c, "settings.manage");
  const set = { value, updatedBy: c.user.id, updatedAt: new Date(), ...(secret !== undefined ? { secretEnc: secret ? encrypt(secret) : null } : {}) };
  await db.insert(s.settings).values({ key: k, ...set }).onConflictDoUpdate({ target: s.settings.key, set });
  await audit(db, c, { action: "SETTINGS_CHANGED", entity: "settings", entityId: k, after: { value, secretChanged: secret !== undefined } });
}
export const company = (q: Q = db) => getSetting<CompanySettings>("company", COMPANY_DEFAULT, q);

/* ---------- small helpers ---------- */
export const one = <T>(rows: T[]): T => { if (!rows[0]) throw notFound(); return rows[0]; };
export const ids = (col: Parameters<typeof inArray>[0], list: string[]) => (list.length ? inArray(col, list) : sql`false`);
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const DB_ERRORS: [RegExp, string][] = [
  [/PAYMENT_LOCKED/, "A payment is never edited. Reverse it and enter it again"], [/PAYMENT_STATUS/, "This payment was already handled"],
  [/OVER_ALLOCATED/, "The distribution is larger than the payment"], [/CURRENCY_MISMATCH/, "The currencies are different"],
  [/ADVANCE_RETURNED/, "A part of this advance was given back. It cannot be used or reversed"], [/ADVANCE_CLOSED/, "Only a confirmed payment can be distributed"], [/PLAN_LOCKED/, "An installment plan is never edited. Make a new one"],
  [/PARTY_MISMATCH/, "The payment belongs to someone else"], [/AMOUNT_BELOW_ZERO/, "The corrected amount cannot be below zero"],
  [/INVOICE_LOCKED/, "An issued invoice is never edited. Cancel it or issue a credit note"], [/AGREED_PRICE_LOCKED/, "An agreed price is never edited. Add a correction with a reason"],
  [/PRICE_HISTORY_LOCKED/, "An old price is never edited. Add a new price"], [/OBLIGATION_CANCELLED/, "This amount was already cancelled"], [/candidates_passport_uq/, "This passport number already belongs to another candidate"],
  [/_name_uq/, "This name already exists"], [/users_email_uq/, "This e-mail already has an account"], [/candidates_passport_dates_ck/, "The passport expiry date must be after the issue date"], [/obligations_once_uq/, "This amount was already agreed for this application"],
];
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const x = e as { message?: string; constraint?: string; cause?: { message?: string; constraint?: string } };
  const text = [x?.message, x?.constraint, x?.cause?.message, x?.cause?.constraint].join(" ");
  // Drizzle puts the SQL text in message; only trust the database's own cause when there is one.
  const own = x?.cause ? [x.cause.message, x.cause.constraint].join(" ") : text;
  for (const [re, msg] of DB_ERRORS) if (re.test(own)) return new AppError(msg);
  console.error("[unexpected]", x?.cause?.message ?? x?.message, (e as Error)?.stack?.split("\n").slice(1, 5).join("\n"));
  return new AppError("Something went wrong. Nothing was saved", 500);
}
