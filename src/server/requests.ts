// "Ask the candidate": a personal link to upload missing files, sent by e-mail or prepared for WhatsApp.
// The token is shown once (in the message) and only its hash is kept. A new link stops the previous one.
// Files arrive as PENDING and go through the same review as any other file.
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, s } from "@/db";
import { getT } from "@/i18n/server";
import type { Locale } from "@/i18n/core";
import { AppError, audit, company, need, notFound, notify, randomToken, rateLimit, sha256, usersWith, type Ctx } from "./core";
import { parse } from "./people";
import { ASKABLE_DOCS, DOC_CATEGORIES, storeFile, type DocCategory } from "./files";
import { sendMail } from "./mail";
import { candidateInScope } from "./scope";

const HOURS = 24, MAX_UPLOADS = 30;
const appUrl = () => (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
const digits = (p: string | null) => (p ?? "").replace(/\D/g, "");

export const askInput = z.object({
  candidateId: z.uuid(),
  channel: z.enum(["EMAIL", "WHATSAPP"]),
  locale: z.enum(["en", "ar", "fr", "sq"]),
  categories: z.array(z.enum(ASKABLE_DOCS as [string, ...string[]])).min(1, "Choose at least one document"),
  note: z.string().trim().max(1000).optional(),
});

/** Makes the link, writes it in the candidate's history, and sends the e-mail or returns the WhatsApp address. */
export async function askCandidate(c: Ctx, raw: unknown) {
  need(c, "documents.upload"); need(c, "comms.send");
  const i = parse(askInput, raw), k = await candidateInScope(c, i.candidateId);
  if (k.status === "ARCHIVED") throw new AppError("This candidate is archived");
  if (i.channel === "EMAIL" && !k.email) throw new AppError("There is no e-mail address on this file");
  if (i.channel === "WHATSAPP" && !digits(k.whatsapp || k.phone)) throw new AppError("There is no phone number on this file");
  await rateLimit(`ask:${c.user.id}`, 60, 3600);
  const token = randomToken(32), link = `${appUrl()}/u/${token}`, t = await getT(i.locale as Locale), co = await company();
  const list = [...new Set(i.categories)].map((x) => `• ${t(DOC_CATEGORIES[x as DocCategory].label)}`).join("\n");
  const subject = t("Documents we still need from you");
  const body = [t("Hello {name},", { name: k.firstName }), "", t("To continue your file we still need:"), list, "", ...(i.note ? [i.note, ""] : []), t("Please send them through this personal link (it works for {h} hours):", { h: HOURS }), link, "", co.name ?? "Globe Bridge Solutions"].join("\n");
  const req = await db.transaction(async (tx) => {
    await tx.update(s.uploadRequests).set({ revokedAt: new Date() }).where(and(eq(s.uploadRequests.candidateId, k.id), isNull(s.uploadRequests.revokedAt)));
    const [r] = await tx.insert(s.uploadRequests).values({ candidateId: k.id, tokenHash: sha256(token), categories: [...new Set(i.categories)], channel: i.channel, locale: i.locale, note: i.note || null, createdBy: c.user.id, expiresAt: new Date(Date.now() + HOURS * 3600e3) }).returning();
    await audit(tx, c, { action: "UPLOAD_LINK_SENT", entity: "candidate", entityId: k.id, summary: `${i.channel}: ${r.categories.join(", ")}`, after: { expiresAt: r.expiresAt } });
    return r;
  });
  const sent = i.channel === "EMAIL" ? await sendMail({ to: k.email!, subject, body, lang: i.locale }) : null;
  // The history keeps the message without the link itself: the link is a key and must not be readable later.
  await db.insert(s.communications).values({ channel: i.channel, direction: "OUT", candidateId: k.id, toAddress: i.channel === "EMAIL" ? k.email : digits(k.whatsapp || k.phone), subject, body: body.replace(link, `[${t("personal upload link")}]`), status: sent?.status ?? "LOGGED", error: sent?.error, sentAt: sent?.status === "SENT" ? new Date() : null, createdBy: c.user.id });
  if (sent?.status === "FAILED") throw new AppError("The e-mail could not be sent: {error}", 502, { error: sent.error ?? "" });
  return { request: req, status: sent?.status ?? "PREPARED", whatsapp: i.channel === "WHATSAPP" ? `https://wa.me/${digits(k.whatsapp || k.phone)}?text=${encodeURIComponent(body)}` : null };
}

export type OpenRequest = { request: typeof s.uploadRequests.$inferSelect; firstName: string; received: { category: string; status: string; fileName: string }[] };
/** The public page: only a live link, only the candidate's first name and what was asked. */
export async function requestByToken(token: string): Promise<OpenRequest> {
  if (!/^[\w-]{40,50}$/.test(token)) throw notFound();
  const [r] = await db.select().from(s.uploadRequests).where(and(eq(s.uploadRequests.tokenHash, sha256(token)), isNull(s.uploadRequests.revokedAt), gt(s.uploadRequests.expiresAt, new Date())));
  if (!r) throw notFound();
  const [k] = await db.select({ firstName: s.candidates.firstName, status: s.candidates.status }).from(s.candidates).where(eq(s.candidates.id, r.candidateId));
  if (!k || k.status === "ARCHIVED") throw notFound();
  const docs = await db.select({ category: s.documents.category, status: s.documents.status, fileName: s.documents.fileName, at: s.documents.createdAt }).from(s.documents).where(and(eq(s.documents.candidateId, r.candidateId), isNull(s.documents.removedAt), gt(s.documents.createdAt, r.createdAt)));
  return { request: r, firstName: k.firstName, received: docs.filter((d) => r.categories.includes(d.category)).map(({ category, status, fileName }) => ({ category, status, fileName })) };
}

/** One file through the link. It joins the candidate's documents as waiting for review, and the team is told. */
export async function uploadByToken(token: string, category: string, f: { name: string; data: Buffer }, ip: string) {
  await rateLimit(`u:${ip}`, 60, 3600);
  const { request: r, firstName } = await requestByToken(token);
  if (!r.categories.includes(category)) throw new AppError("This document was not asked for");
  if (r.uploads >= MAX_UPLOADS) throw new AppError("Too many files through this link. Please ask for a new one");
  const who = { label: `${firstName} (${"upload link"})`, ip };
  return db.transaction(async (tx) => {
    const doc = await storeFile(tx, { id: null, label: who.label }, { ownerType: "CANDIDATE", ownerId: r.candidateId, candidateId: r.candidateId, category: category as DocCategory }, f);
    if (category === "PHOTO") { const [k] = await tx.select({ p: s.candidates.photoDocId, ref: s.candidates.ref }).from(s.candidates).where(eq(s.candidates.id, r.candidateId)); if (!k.p) await tx.update(s.candidates).set({ photoDocId: doc.id }).where(eq(s.candidates.id, r.candidateId)); }
    await tx.update(s.uploadRequests).set({ uploads: r.uploads + 1 }).where(eq(s.uploadRequests.id, r.id));
    await audit(tx, who, { action: "FILE_UPLOADED", entity: "document", entityId: doc.id, summary: `${category}: ${doc.fileName} (upload link)` });
    const [k] = await tx.select({ ref: s.candidates.ref, to: s.candidates.assignedTo }).from(s.candidates).where(eq(s.candidates.id, r.candidateId));
    await notify(tx, [k.to, r.createdBy, ...(await usersWith(tx, "documents.review"))], "Candidate {ref} sent a file to review", `/candidates/${r.candidateId}?tab=documents`, { ref: k.ref });
    return doc;
  });
}

/** The last link of a candidate, for the staff page: when it was sent and until when it works. */
export const lastRequest = async (candidateId: string) => (await db.select().from(s.uploadRequests).where(eq(s.uploadRequests.candidateId, candidateId)).orderBy(s.uploadRequests.createdAt)).at(-1) ?? null;
