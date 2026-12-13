import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, s, type Tx } from "@/db";
import { AppError, audit, can, decrypt, encrypt, hashPassword, need, notFound, notify, one, randomToken, rateLimit, safeEqual, sha256, usersWith, verifyPassword, type Ctx } from "./core";
import { rows } from "./finance";
import { EMPLOYER_CATEGORIES } from "./files";
import { candidateScope } from "./scope";
import { moveStage, parse, stageList } from "./people";
import { randomInt } from "node:crypto";

const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
export const shareInput = z.object({
  title: z.string().trim().min(2, "Enter a title").max(200), employerId: z.uuid("Choose the employer"), contactName: opt(z.string().trim().max(200)), contactEmail: opt(z.email("The e-mail address is not valid")),
  jobId: opt(z.uuid()), destination: opt(z.string().regex(/^[A-Z]{2}$/)), professionId: opt(z.uuid()), message: opt(z.string().trim().max(2000)), password: opt(z.string().min(6, "The link password needs at least 6 characters").max(100)),
  requireOtp: z.boolean().default(false), allowDownload: z.boolean().default(false), days: z.coerce.number().int().min(1).max(180).default(14), candidateIds: z.array(z.uuid()).min(1, "Choose at least one candidate").max(200),
});
export type ShareLink = typeof s.shareLinks.$inferSelect;
export const linkState = (l: Pick<ShareLink, "revokedAt" | "expiresAt">): "ACTIVE" | "EXPIRED" | "REVOKED" => (l.revokedAt ? "REVOKED" : l.expiresAt < new Date() ? "EXPIRED" : "ACTIVE");

export async function createShareLink(c: Ctx, raw: unknown) {
  need(c, "sharing.manage");
  const i = parse(shareInput, raw), ids = [...new Set(i.candidateIds)];
  if (i.requireOtp && !i.contactEmail) throw new AppError("An e-mail code needs the contact's e-mail address");
  const list = await db.select({ k: s.candidates }).from(s.candidates).where(and(inArray(s.candidates.id, ids), candidateScope(c), eq(s.candidates.status, "ACTIVE")));
  if (list.length !== ids.length) throw new AppError("Some candidates are not available");
  const noConsent = list.filter((x) => !x.k.shareConsent);
  if (noConsent.length) throw new AppError("These candidates did not agree to be shown to employers: {list}", 400, { list: noConsent.map((x) => x.k.ref).join(", ") });
  const token = randomToken(32);
  return db.transaction(async (tx) => {
    if (i.jobId) { const j = one(await tx.select().from(s.jobs).where(eq(s.jobs.id, i.jobId))); if (j.employerId !== i.employerId) throw new AppError("This job belongs to another employer"); i.destination ??= j.destination; i.professionId ??= j.professionId; }
    const { password, days, candidateIds: _ids, ...rest } = i;
    const [l] = await tx.insert(s.shareLinks).values({ ...rest, tokenHash: sha256(token), tokenEnc: encrypt(token), passwordHash: password ? await hashPassword(password) : null, expiresAt: new Date(Date.now() + days * 864e5), createdBy: c.user.id }).returning();
    const order = new Map((await stageList(tx)).map((x) => [x.code, x]));
    for (const [sort, id] of ids.entries()) {
      // The link works on the candidate's own application for this employer, never on a copy.
      const apps = await tx.select().from(s.applications).where(and(eq(s.applications.candidateId, id), eq(s.applications.employerId, i.employerId))).orderBy(desc(s.applications.createdAt));
      const app = apps.find((a) => (!i.jobId || a.jobId === i.jobId) && !["REJECTED", "CANCELLED", "COMPLETED"].includes(a.stage));
      await tx.insert(s.shareLinkCandidates).values({ linkId: l.id, candidateId: id, applicationId: app?.id ?? null, sort });
      if (app && order.get(app.stage)?.kind === "MAIN" && order.get(app.stage)!.sort < order.get("SUBMITTED")!.sort) await moveStage({ label: c.label, system: true }, app.id, "SUBMITTED", `Shared: ${l.title}`, tx);
    }
    await tx.insert(s.shareEvents).values({ linkId: l.id, kind: "CREATED", detail: c.label });
    await audit(tx, c, { action: "LINK_CREATED", entity: "share_link", entityId: l.id, summary: `${l.title}: ${ids.length}`, after: { employerId: l.employerId, candidates: list.map((x) => x.k.ref), expiresAt: l.expiresAt } });
    return { link: l, token };
  });
}
export async function linkToken(c: Ctx, id: string) { need(c, "sharing.manage"); const l = one(await db.select().from(s.shareLinks).where(eq(s.shareLinks.id, id))); return decrypt(l.tokenEnc); }
export async function revokeLink(c: Ctx, id: string) {
  need(c, "sharing.manage");
  await db.transaction(async (tx) => {
    const [l] = await tx.update(s.shareLinks).set({ revokedAt: new Date(), revokedBy: c.user.id }).where(and(eq(s.shareLinks.id, id), isNull(s.shareLinks.revokedAt))).returning();
    if (!l) throw notFound();
    await tx.delete(s.shareSessions).where(eq(s.shareSessions.linkId, id));
    await tx.insert(s.shareEvents).values({ linkId: id, kind: "REVOKED", detail: c.label });
    await audit(tx, c, { action: "LINK_REVOKED", entity: "share_link", entityId: id, summary: l.title });
  });
}
export function listLinks(c: Ctx, employerId?: string) {
  need(c, "sharing.manage");
  return db.select({
    l: s.shareLinks, employer: s.employers.name, by: s.users.name, candidates: sql<number>`(select count(*)::int from share_link_candidates x where x.link_id = ${s.shareLinks.id})`,
    opened: sql<string | null>`(select min(e.at) from share_events e where e.link_id = ${s.shareLinks.id} and e.kind = 'OPENED')`, videos: sql<number>`(select count(distinct e.candidate_id)::int from share_events e where e.link_id = ${s.shareLinks.id} and e.kind = 'VIDEO_PLAYED')`,
    decisions: sql<number>`(select count(distinct r.candidate_id)::int from employer_reviews r where r.link_id = ${s.shareLinks.id} and r.decision <> 'COMMENT')`,
  }).from(s.shareLinks).innerJoin(s.employers, eq(s.employers.id, s.shareLinks.employerId)).leftJoin(s.users, eq(s.users.id, s.shareLinks.createdBy)).where(employerId ? eq(s.shareLinks.employerId, employerId) : undefined).orderBy(desc(s.shareLinks.createdAt)).limit(300);
}
export async function linkDetail(c: Ctx, id: string) {
  need(c, "sharing.manage");
  const link = one(await db.select({ l: s.shareLinks, employer: s.employers.name }).from(s.shareLinks).innerJoin(s.employers, eq(s.employers.id, s.shareLinks.employerId)).where(eq(s.shareLinks.id, id)));
  const [candidates, events, reviews] = await Promise.all([
    db.select({ k: s.candidates, applicationId: s.shareLinkCandidates.applicationId }).from(s.shareLinkCandidates).innerJoin(s.candidates, eq(s.candidates.id, s.shareLinkCandidates.candidateId)).where(eq(s.shareLinkCandidates.linkId, id)).orderBy(asc(s.shareLinkCandidates.sort)),
    db.select().from(s.shareEvents).where(eq(s.shareEvents.linkId, id)).orderBy(desc(s.shareEvents.at)).limit(300),
    db.select().from(s.employerReviews).where(eq(s.employerReviews.linkId, id)).orderBy(desc(s.employerReviews.at)),
  ]);
  return { ...link, candidates, events, reviews };
}

/* ================= the employer's side: no account, only the link ================= */
export async function linkByToken(token: string): Promise<ShareLink> {
  if (!/^[\w-]{40,50}$/.test(token)) throw notFound();
  const [l] = await db.select().from(s.shareLinks).where(eq(s.shareLinks.tokenHash, sha256(token)));
  if (!l || linkState(l) !== "ACTIVE") throw notFound();
  return l;
}
export type Gate = { link: ShareLink; ok: boolean; needPassword: boolean; needOtp: boolean; sessionId?: string };
export async function gate(token: string, cookie?: string): Promise<Gate> {
  const link = await linkByToken(token);
  const guarded = !!link.passwordHash || link.requireOtp;
  const [ses] = cookie ? await db.select().from(s.shareSessions).where(and(eq(s.shareSessions.tokenHash, sha256(cookie)), eq(s.shareSessions.linkId, link.id), gt(s.shareSessions.expiresAt, new Date()))) : [];
  const ok = ses?.verified || !guarded;
  return { link, ok, needPassword: !ok && !!link.passwordHash && !ses, needOtp: !ok && link.requireOtp && (!link.passwordHash || !!ses), sessionId: ses?.id };
}
/** Step 1: the password (when there is one). Returns a cookie value, and an e-mail code when the link asks for it. */
export async function openGate(token: string, password: string | null, ip: string) {
  const link = await linkByToken(token);
  await rateLimit(`share:${link.id}:${ip}`, 10, 900);
  if (link.passwordHash && !(await verifyPassword(password ?? "", link.passwordHash))) throw new AppError("The password is not correct", 403);
  const cookie = randomToken(32), otp = link.requireOtp ? String(randomInt(0, 1_000_000)).padStart(6, "0") : null;
  await db.insert(s.shareSessions).values({ linkId: link.id, tokenHash: sha256(cookie), otpHash: otp ? sha256(`${link.id}:${otp}`) : null, verified: !otp, expiresAt: new Date(Date.now() + (otp ? 15 * 60e3 : 12 * 3600e3)) });
  return { cookie, otp, email: link.contactEmail, link };
}
export async function checkOtp(token: string, cookie: string, code: string) {
  const g = await gate(token, cookie);
  if (!g.sessionId) throw new AppError("The code has expired. Ask for a new one", 403);
  const [x] = await db.update(s.shareSessions).set({ otpAttempts: sql`${s.shareSessions.otpAttempts} + 1` }).where(and(eq(s.shareSessions.id, g.sessionId), sql`${s.shareSessions.otpAttempts} < 5`)).returning();
  if (!x?.otpHash) throw new AppError("The code has expired. Ask for a new one", 403);
  if (!safeEqual(x.otpHash, sha256(`${g.link.id}:${code.trim()}`))) throw new AppError("The code is not correct", 403);
  await db.update(s.shareSessions).set({ verified: true, otpHash: null, expiresAt: new Date(Date.now() + 12 * 3600e3) }).where(eq(s.shareSessions.id, x.id));
}
/** Exactly what an employer may know. Built field by field, so a new private column can never leak by accident. */
export async function employerView(link: ShareLink) {
  const list = await db.select({ k: s.candidates, profession: s.professions.name }).from(s.shareLinkCandidates).innerJoin(s.candidates, eq(s.candidates.id, s.shareLinkCandidates.candidateId)).leftJoin(s.professions, eq(s.professions.id, s.candidates.mainProfessionId))
    .where(and(eq(s.shareLinkCandidates.linkId, link.id), eq(s.candidates.status, "ACTIVE"), eq(s.candidates.shareConsent, true))).orderBy(asc(s.shareLinkCandidates.sort));
  const ids = list.map((x) => x.k.id);
  const [docs, reviews, extra] = ids.length ? await Promise.all([
    db.select({ id: s.documents.id, candidateId: s.documents.candidateId, category: s.documents.category }).from(s.documents).where(and(inArray(s.documents.candidateId, ids), inArray(s.documents.category, EMPLOYER_CATEGORIES), eq(s.documents.status, "APPROVED"), isNull(s.documents.removedAt))).orderBy(desc(s.documents.createdAt)),
    db.select().from(s.employerReviews).where(eq(s.employerReviews.linkId, link.id)).orderBy(desc(s.employerReviews.at)),
    rows<{ candidate_id: string; name: string }>(db, sql`select cp.candidate_id, p.name from candidate_professions cp join professions p on p.id = cp.profession_id where cp.candidate_id in (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})`),
  ]) : [[], [], []];
  return list.map(({ k, profession }) => {
    const mine = docs.filter((d) => d.candidateId === k.id), pick = (cat: string) => mine.find((d) => d.category === cat)?.id ?? null;
    const r = reviews.filter((x) => x.candidateId === k.id);
    return {
      id: k.id, ref: k.ref, name: k.displayName || [k.firstName, k.lastName ? `${k.lastName[0]}.` : ""].filter(Boolean).join(" "), nationality: k.nationality, destination: link.destination ?? k.preferredDestination,
      profession, otherProfessions: extra.filter((e) => e.candidate_id === k.id && e.name !== profession).map((e) => e.name), skills: k.skills, yearsExperience: k.yearsExperience, experience: k.experience, education: k.education,
      languages: k.languages, availability: k.availability, photo: pick("PHOTO"), introVideo: pick("INTRO_VIDEO"), workVideo: pick("WORK_VIDEO"),
      decision: r.find((x) => x.decision !== "COMMENT")?.decision ?? null, comments: r.filter((x) => x.comment).map((x) => ({ at: x.at.toISOString(), text: x.comment!, by: x.reviewerName })),
    };
  });
}
export type EmployerCandidate = Awaited<ReturnType<typeof employerView>>[number];
/** A file for this link: only approved photo/video of a candidate who is in the link and agreed. */
export async function employerFile(link: ShareLink, docId: string) {
  const [d] = await db.select({ d: s.documents }).from(s.documents).innerJoin(s.shareLinkCandidates, and(eq(s.shareLinkCandidates.candidateId, s.documents.candidateId), eq(s.shareLinkCandidates.linkId, link.id))).innerJoin(s.candidates, eq(s.candidates.id, s.documents.candidateId))
    .where(and(eq(s.documents.id, docId), inArray(s.documents.category, EMPLOYER_CATEGORIES), eq(s.documents.status, "APPROVED"), isNull(s.documents.removedAt), eq(s.candidates.shareConsent, true), eq(s.candidates.status, "ACTIVE")));
  if (!d) throw notFound();
  return d.d;
}
export async function logShare(linkId: string, kind: "OPENED" | "VIDEO_PLAYED" | "EMAILED", candidateId?: string, detail?: string) {
  const [last] = await db.select({ at: s.shareEvents.at }).from(s.shareEvents).where(and(eq(s.shareEvents.linkId, linkId), eq(s.shareEvents.kind, kind), candidateId ? eq(s.shareEvents.candidateId, candidateId) : undefined)).orderBy(desc(s.shareEvents.at)).limit(1);
  if (kind !== "EMAILED" && last && Date.now() - last.at.getTime() < 5 * 60e3) return;
  await db.insert(s.shareEvents).values({ linkId, kind, candidateId, detail });
}
export const decisionInput = z.object({ candidateId: z.uuid(), decision: z.enum(["APPROVED", "REJECTED", "SHORTLISTED", "INTERVIEW", "MORE_INFO", "COMMENT"]), comment: opt(z.string().trim().max(2000)), reviewerName: z.string().trim().min(2, "Enter your name").max(200) });
const STAGE_FOR: Record<string, string> = { APPROVED: "EMPLOYER_APPROVED", SHORTLISTED: "SHORTLISTED" };
/** The employer's answer updates the application's timeline. It is never a visa approval or a placement. */
export async function submitDecision(link: ShareLink, raw: unknown) {
  const i = parse(decisionInput, raw);
  if (i.decision === "COMMENT" && !i.comment) throw new AppError("Write your comment");
  await rateLimit(`decision:${link.id}`, 400, 3600);
  return db.transaction(async (tx: Tx) => {
    const [lc] = await tx.select().from(s.shareLinkCandidates).innerJoin(s.candidates, eq(s.candidates.id, s.shareLinkCandidates.candidateId)).where(and(eq(s.shareLinkCandidates.linkId, link.id), eq(s.shareLinkCandidates.candidateId, i.candidateId), eq(s.candidates.shareConsent, true))).for("update");
    if (!lc) throw notFound();
    const k = lc.candidates, appId = lc.share_link_candidates.applicationId;
    const [last] = await tx.select().from(s.employerReviews).where(and(eq(s.employerReviews.linkId, link.id), eq(s.employerReviews.candidateId, k.id))).orderBy(desc(s.employerReviews.at)).limit(1);
    if (last && last.decision === i.decision && (last.comment ?? null) === (i.comment ?? null)) return last; // pressed twice
    const [r] = await tx.insert(s.employerReviews).values({ linkId: link.id, candidateId: k.id, applicationId: appId, employerId: link.employerId, jobId: link.jobId, decision: i.decision, comment: i.comment, reviewerName: i.reviewerName, reviewerEmail: link.contactEmail }).returning();
    await tx.insert(s.shareEvents).values({ linkId: link.id, candidateId: k.id, kind: "DECISION", detail: i.decision });
    const who = { label: `${i.reviewerName} (employer)`, system: true as const };
    let staff: string | null = k.assignedTo;
    if (appId) {
      const a = one(await tx.select().from(s.applications).where(eq(s.applications.id, appId)));
      staff = a.assignedTo ?? staff;
      const st = new Map((await stageList(tx)).map((x) => [x.code, x])), cur = st.get(a.stage)!, to = STAGE_FOR[i.decision];
      if (to && cur.kind === "MAIN" && cur.sort < st.get(to)!.sort) await moveStage(who, appId, to, i.comment ?? `Employer: ${i.decision}`, tx);
      if (i.decision === "REJECTED" && cur.kind === "MAIN" && cur.sort <= st.get("INTERVIEW")!.sort) await moveStage(who, appId, "REJECTED", i.comment || "Rejected by the employer", tx);
      if (i.decision === "INTERVIEW") await tx.insert(s.interviews).values({ applicationId: appId, status: "REQUESTED", note: i.comment ?? `Asked by ${i.reviewerName}` });
    }
    await audit(tx, { label: who.label }, { action: "EMPLOYER_DECISION", entity: "candidate", entityId: k.id, summary: `${k.ref}: ${i.decision}`, after: { link: link.title, comment: i.comment } });
    await notify(tx, [staff, link.createdBy, ...(staff ? [] : await usersWith(tx, "sharing.manage"))], "The employer answered about {ref}: {decision}", "/sharing/reviews", { ref: k.ref, decision: i.decision });
    return r;
  });
}
export async function reviewQueue(c: Ctx, f: { open?: boolean } = { open: true }) {
  if (!can(c, "sharing.manage")) need(c, "applications.edit");
  return db.select({ r: s.employerReviews, k: s.candidates, employer: s.employers.name, link: s.shareLinks.title, job: s.jobs.title, stage: s.applications.stage, appRef: s.applications.ref }).from(s.employerReviews).innerJoin(s.candidates, eq(s.candidates.id, s.employerReviews.candidateId)).innerJoin(s.employers, eq(s.employers.id, s.employerReviews.employerId)).innerJoin(s.shareLinks, eq(s.shareLinks.id, s.employerReviews.linkId)).leftJoin(s.jobs, eq(s.jobs.id, s.employerReviews.jobId)).leftJoin(s.applications, eq(s.applications.id, s.employerReviews.applicationId))
    .where(and(candidateScope(c), f.open ? isNull(s.employerReviews.handledAt) : undefined)).orderBy(desc(s.employerReviews.at)).limit(300);
}
export async function handleReview(c: Ctx, id: string) {
  if (!can(c, "sharing.manage")) need(c, "applications.edit");
  const [r] = await db.select({ r: s.employerReviews }).from(s.employerReviews).innerJoin(s.candidates, eq(s.candidates.id, s.employerReviews.candidateId)).where(and(eq(s.employerReviews.id, id), candidateScope(c)));
  if (!r) throw notFound();
  await db.update(s.employerReviews).set({ handledAt: new Date(), handledBy: c.user.id }).where(eq(s.employerReviews.id, id));
  await audit(db, c, { action: "REVIEW_HANDLED", entity: "candidate", entityId: r.r.candidateId });
}

/** For an employer with an account: the links that were made for their own company, nothing else. */
export async function employerLinks(c: Ctx) {
  if (c.user.role !== "EMPLOYER_USER" || !c.user.employerId) return [];
  const list = await db.select({ l: s.shareLinks, n: sql<number>`(select count(*)::int from share_link_candidates x where x.link_id = ${s.shareLinks.id})` }).from(s.shareLinks).where(and(eq(s.shareLinks.employerId, c.user.employerId), isNull(s.shareLinks.revokedAt), gt(s.shareLinks.expiresAt, new Date()))).orderBy(desc(s.shareLinks.createdAt)).limit(100);
  return list.map(({ l, n }) => ({ id: l.id, title: l.title, n, expiresAt: l.expiresAt, token: decrypt(l.tokenEnc) }));
}
