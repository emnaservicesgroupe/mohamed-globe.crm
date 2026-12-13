import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import { z } from "zod";
import { db, s } from "@/db";
import { AppError, audit, can, company, getSecret, getSetting, need, notFound, one, type Ctx } from "./core";
import { candidateInScope } from "./scope";
import { candidateWhere, parse, type Candidate, type CandidateFilter } from "./people";

export type Lang = "en" | "ar" | "fr" | "sq";
export type MailContent = Partial<Record<Lang, { subject: string; body: string }>>;
/** OFF = nothing leaves. OUTBOX = saved as files on this computer for testing. SMTP = really sent. */
export const MAIL_DEFAULT = { mode: "OUTBOX" as "OFF" | "OUTBOX" | "SMTP", host: "", port: 465, user: "", from: "" };
export const captured: { to: string; subject: string; text: string; headers: Record<string, string> }[] = [];
export type SendResult = { status: "SENT" | "SKIPPED" | "FAILED"; error: string | null };
const appUrl = () => (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function html(body: string, lang: Lang, co: string, unsub?: string) {
  const out: Record<Lang, string> = { en: "Stop receiving these e-mails", ar: "إيقاف استلام هذه الرسائل", fr: "Ne plus recevoir ces e-mails", sq: "Mos merr më këto e-maile" };
  return `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><body style="margin:0;background:#EAF3FC;font-family:Arial,sans-serif;color:#0A2342"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px"><table role="presentation" width="600" style="max-width:600px;background:#fff;border-top:4px solid #BF9646" cellpadding="0" cellspacing="0"><tr><td style="padding:24px 32px;font-size:18px;font-weight:bold">${esc(co)}</td></tr><tr><td style="padding:0 32px 24px;font-size:15px;line-height:1.6">${esc(body).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0A2342">$1</a>').replace(/\n/g, "<br>")}</td></tr>${unsub ? `<tr><td style="padding:16px 32px;font-size:12px;color:#5b6b7f;border-top:1px solid #e3e9f0"><a href="${unsub}" style="color:#5b6b7f">${out[lang]}</a></td></tr>` : ""}</table></td></tr></table></body></html>`;
}
/** One message to one person. Nobody ever sees another recipient. */
export async function sendMail(m: { to: string; subject: string; body: string; lang?: Lang; unsubToken?: string }): Promise<SendResult> {
  if (!z.email().safeParse(m.to).success) return { status: "FAILED", error: "The e-mail address is not valid" };
  const cfg = await getSetting("mail", MAIL_DEFAULT), co = await company(), subject = m.subject.replace(/[\r\n]+/g, " ").slice(0, 300);
  const unsub = m.unsubToken ? `${appUrl()}/unsubscribe/${m.unsubToken}` : undefined;
  const headers: Record<string, string> = unsub ? { "List-Unsubscribe": `<${unsub}>` } : {};
  if (process.env.EMAIL_MODE === "capture") { captured.push({ to: m.to, subject, text: m.body, headers }); return { status: "SENT", error: null }; }
  if (cfg.mode === "OFF") return { status: "SKIPPED", error: "E-mail is switched off" };
  const msg = { from: cfg.from || `${co.name} <${co.email}>`, to: m.to, subject, text: unsub ? `${m.body}\n\n${unsub}` : m.body, html: html(m.body, m.lang ?? "en", co.name, unsub), headers };
  try {
    if (cfg.mode === "OUTBOX") {
      const built = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail(msg), dir = path.resolve(/* turbopackIgnore: true */ "data/outbox");
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 7)}.eml`), built.message as Buffer, { mode: 0o600 });
      return { status: "SKIPPED", error: "Test mode: saved on this computer, not really sent" };
    }
    const pass = await getSecret("mail");
    const t = nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.port === 465, requireTLS: cfg.port !== 465, auth: cfg.user ? { user: cfg.user, pass: pass ?? "" } : undefined, connectionTimeout: 15_000 });
    await t.sendMail(msg);
    return { status: "SENT", error: null };
  } catch (e) { return { status: "FAILED", error: (e as Error).message.slice(0, 300) }; }
}

/* ================= contact history ================= */
const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
export const contactInput = z.object({ channel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "NOTE"]), direction: z.enum(["OUT", "IN", "INTERNAL"]).default("OUT"), subject: opt(z.string().trim().max(300)), body: opt(z.string().trim().max(10000)), candidateId: opt(z.uuid()), employerId: opt(z.uuid()), agencyId: opt(z.uuid()), recruiterId: opt(z.uuid()), send: z.boolean().default(false) });
/** Writes down a call or note, or really sends one e-mail, and keeps it in the person's or company's history. */
export async function contact(c: Ctx, raw: unknown) {
  const i = parse(contactInput, raw), { send, ...row } = i;
  if (i.channel === "NOTE" || !send) { if (!c.staff) throw notFound(); } else need(c, "comms.send");
  if ([i.candidateId, i.employerId, i.agencyId, i.recruiterId].filter(Boolean).length !== 1) throw new AppError("Choose one person or company");
  if (!i.body) throw new AppError("Write the message");
  let to: string | null = null, lang: Lang = "en";
  if (i.candidateId) { const k = await candidateInScope(c, i.candidateId); to = k.email; lang = k.preferredLocale; }
  else { need(c, "partners.view"); const t = (i.employerId ? s.employers : i.agencyId ? s.agencies : s.recruiters) as typeof s.employers; to = one(await db.select().from(t).where(eq(t.id, (i.employerId ?? i.agencyId ?? i.recruiterId)!))).email; }
  let r: SendResult | null = null;
  if (send) { if (i.channel !== "EMAIL") throw new AppError("Only e-mails are sent from here"); if (!to) throw new AppError("There is no e-mail address on this file"); if (!i.subject) throw new AppError("Write the subject"); r = await sendMail({ to, subject: i.subject, body: i.body, lang }); }
  const [m] = await db.insert(s.communications).values({ ...row, toAddress: send ? to : null, status: r?.status ?? "LOGGED", error: r?.error, sentAt: r?.status === "SENT" ? new Date() : null, createdBy: c.user.id }).returning();
  await audit(db, c, { action: send ? "EMAIL_SENT" : "CONTACT_LOGGED", entity: "communication", entityId: m.id, summary: `${i.channel} ${i.subject ?? ""}`.trim(), after: { status: m.status } });
  return m;
}
export const contactsOf = (f: { candidateId?: string; employerId?: string; agencyId?: string; recruiterId?: string }) => db.select({ m: s.communications, by: s.users.name }).from(s.communications).leftJoin(s.users, eq(s.users.id, s.communications.createdBy))
  .where(and(f.candidateId ? eq(s.communications.candidateId, f.candidateId) : undefined, f.employerId ? eq(s.communications.employerId, f.employerId) : undefined, f.agencyId ? eq(s.communications.agencyId, f.agencyId) : undefined, f.recruiterId ? eq(s.communications.recruiterId, f.recruiterId) : undefined)).orderBy(desc(s.communications.createdAt)).limit(200);

/* ================= campaigns ================= */
export const fill = (t: string, k: Pick<Candidate, "firstName" | "lastName" | "ref">) => t.replace(/\{\{\s*(first_name|last_name|reference)\s*\}\}/g, (_, f) => ({ first_name: k.firstName, last_name: k.lastName ?? "", reference: k.ref })[f as "reference"]);
const contentFor = (c: MailContent, l: Lang) => { const lang = c[l]?.subject && c[l]?.body ? l : (["en", "fr", "ar", "sq"] as const).find((x) => c[x]?.subject && c[x]?.body); return lang ? { lang, ...c[lang]! } : null; };
const part = z.object({ subject: z.string().trim().max(300), body: z.string().trim().max(20000) });
export const campaignInput = z.object({ name: z.string().trim().min(2, "Enter a name").max(200), content: z.partialRecord(z.enum(["en", "ar", "fr", "sq"]), part), filter: z.record(z.string(), z.unknown()).default({}) });
export async function saveCampaign(c: Ctx, raw: unknown, id?: string) {
  need(c, "campaigns.manage");
  const i = parse(campaignInput, raw);
  if (!contentFor(i.content, "en")) throw new AppError("Write the subject and message in at least one language");
  for (const [k, v] of Object.entries(i.content)) if (v && !v.subject !== !v.body) throw new AppError("The {lang} version needs both a subject and a message", 400, { lang: k });
  if (id) { const [r] = await db.update(s.campaigns).set({ ...i, testedAt: null }).where(and(eq(s.campaigns.id, id), eq(s.campaigns.status, "DRAFT"))).returning(); if (!r) throw new AppError("A campaign that was sent cannot be changed"); return r; }
  const [r] = await db.insert(s.campaigns).values({ ...i, createdBy: c.user.id }).returning();
  await audit(db, c, { action: "CAMPAIGN_DRAFTED", entity: "campaign", entityId: r.id, summary: r.name });
  return r;
}
export type Audience = { matched: number; eligible: Candidate[]; noEmail: number; invalid: number; noConsent: number; unsubscribed: number; duplicate: number };
/** Everybody who matches, and exactly why somebody is left out. */
export async function audience(c: Ctx, filter: CandidateFilter): Promise<Audience> {
  need(c, "campaigns.manage");
  const list = await db.select().from(s.candidates).where(candidateWhere(c, { ...filter, status: "ACTIVE" })).orderBy(asc(s.candidates.ref)).limit(20000);
  const a: Audience = { matched: list.length, eligible: [], noEmail: 0, invalid: 0, noConsent: 0, unsubscribed: 0, duplicate: 0 }, seen = new Set<string>();
  for (const k of list) {
    if (!k.email) a.noEmail++; else if (!z.email().safeParse(k.email).success) a.invalid++; else if (k.unsubscribedAt) a.unsubscribed++; else if (!k.emailConsent) a.noConsent++;
    else if (seen.has(k.email.toLowerCase())) a.duplicate++; else { seen.add(k.email.toLowerCase()); a.eligible.push(k); }
  }
  return a;
}
export async function testCampaign(c: Ctx, id: string, to: string) {
  need(c, "campaigns.manage");
  const p = one(await db.select().from(s.campaigns).where(eq(s.campaigns.id, id)));
  const out: SendResult[] = [];
  for (const l of ["en", "ar", "fr", "sq"] as const) if (p.content[l]?.subject) out.push(await sendMail({ to, subject: `[TEST] ${fill(p.content[l]!.subject, { firstName: c.user.name.split(" ")[0], lastName: "", ref: "GB-TEST" })}`, body: fill(p.content[l]!.body, { firstName: c.user.name.split(" ")[0], lastName: "", ref: "GB-TEST" }), lang: l }));
  const bad = out.find((r) => r.status === "FAILED" || r.error === "E-mail is switched off");
  if (bad) throw new AppError("The test e-mail failed: {error}", 400, { error: bad.error ?? "" });
  await db.update(s.campaigns).set({ testedAt: new Date() }).where(eq(s.campaigns.id, id));
  await audit(db, c, { action: "CAMPAIGN_TESTED", entity: "campaign", entityId: id, summary: p.name });
  return out[0];
}
/** The person must confirm the exact number they saw. If the list changed since, nothing is sent. */
export async function confirmCampaign(c: Ctx, id: string, count: number) {
  need(c, "campaigns.manage");
  const p = one(await db.select().from(s.campaigns).where(eq(s.campaigns.id, id)));
  if (p.status !== "DRAFT") throw new AppError("This campaign was already sent");
  if (!p.testedAt) throw new AppError("Send yourself a test first");
  const a = await audience(c, p.filter as CandidateFilter);
  if (!a.eligible.length) throw new AppError("Nobody can receive this e-mail");
  if (a.eligible.length !== count) throw new AppError("The list changed: now {n} people. Check it and confirm again", 409, { n: String(a.eligible.length) });
  await db.transaction(async (tx) => {
    const [u] = await tx.update(s.campaigns).set({ status: "SENDING", confirmedBy: c.user.id, confirmedAt: new Date(), confirmedCount: count }).where(and(eq(s.campaigns.id, id), eq(s.campaigns.status, "DRAFT"))).returning();
    if (!u) throw new AppError("This campaign was already sent");
    for (let x = 0; x < a.eligible.length; x += 500) await tx.insert(s.communications).values(a.eligible.slice(x, x + 500).map((k) => { const t = contentFor(p.content, k.preferredLocale)!; return { channel: "EMAIL" as const, direction: "OUT" as const, candidateId: k.id, campaignId: id, toAddress: k.email, subject: fill(t.subject, k), body: fill(t.body, k), status: "QUEUED" as const, createdBy: c.user.id }; }));
    await audit(tx, c, { action: "CAMPAIGN_CONFIRMED", entity: "campaign", entityId: id, summary: `${p.name}: ${count}` });
  });
}
const running = new Set<string>();
/** Sends what is still queued, one by one. Safe to call again after a restart: nobody receives it twice. */
export async function runCampaign(id: string, pauseMs = 250) {
  if (running.has(id)) return;
  running.add(id);
  try {
    for (;;) {
      const [m] = await db.update(s.communications).set({ status: "FAILED", error: "Interrupted while sending" }).where(eq(s.communications.id, sql`(select id from communications where campaign_id = ${id} and status = 'QUEUED' order by created_at, id limit 1 for update skip locked)`)).returning();
      if (!m) break;
      const [k] = await db.select().from(s.candidates).where(eq(s.candidates.id, m.candidateId!));
      const r: SendResult = !k?.emailConsent || k.unsubscribedAt ? { status: "SKIPPED", error: "Unsubscribed before sending" } : await sendMail({ to: m.toAddress!, subject: m.subject!, body: m.body!, lang: k.preferredLocale, unsubToken: k.unsubToken });
      await db.update(s.communications).set({ status: r.status, error: r.error, sentAt: r.status === "SENT" ? new Date() : null }).where(eq(s.communications.id, m.id));
      if (pauseMs) await new Promise((ok) => setTimeout(ok, pauseMs));
    }
    await db.update(s.campaigns).set({ status: "SENT" }).where(and(eq(s.campaigns.id, id), eq(s.campaigns.status, "SENDING")));
  } finally { running.delete(id); }
}
export async function campaignStats(id: string) { const r = await db.select({ st: s.communications.status, n: sql<number>`count(*)::int` }).from(s.communications).where(eq(s.communications.campaignId, id)).groupBy(s.communications.status); return Object.fromEntries(r.map((x) => [x.st, x.n])) as Record<string, number>; }
export async function unsubscribe(token: string) {
  const [k] = await db.update(s.candidates).set({ unsubscribedAt: new Date(), emailConsent: false }).where(and(eq(s.candidates.unsubToken, token), isNull(s.candidates.unsubscribedAt))).returning();
  if (k) await audit(db, { label: "Unsubscribe link" }, { action: "UNSUBSCRIBED", entity: "candidate", entityId: k.id, summary: k.ref });
}
export const mayCampaign = (c: Ctx) => can(c, "campaigns.manage");
