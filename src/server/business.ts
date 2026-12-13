import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, s, type Tx } from "@/db";
import type { Currency } from "@/lib/money";
import { AppError, audit, can, diff, forbidden, need, nextNumber, notFound, notify, one, usersWith, type Ctx } from "./core";
import { setPrice, type Party, type PriceInput } from "./finance";
import { applicationInScope, candidateInScope, candidateScope } from "./scope";
import { fullName, parse, type Candidate } from "./people";

const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
const text = (m = 200) => opt(z.string().trim().max(m));
const day = opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));
const uid = opt(z.uuid());

/* ================= employers, agencies, recruitment companies ================= */
export type Kind = "employers" | "agencies" | "recruiters";
export const KINDS = {
  employers: { table: s.employers, party: "EMPLOYER" as Party, column: s.applications.employerId, one: "Employer" },
  agencies: { table: s.agencies, party: "AGENCY" as Party, column: s.applications.agencyId, one: "Agency" },
  recruiters: { table: s.recruiters, party: "SUPPLIER" as Party, column: s.applications.recruiterId, one: "Recruitment company" },
};
export const businessInput = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(200), countryCode: opt(z.string().regex(/^[A-Z]{2}$/)), city: text(), address: text(400),
  website: opt(z.string().trim().max(300).refine((v) => !/^\s*(javascript|data):/i.test(v), "The website address is not valid")), contactPerson: text(), email: opt(z.email("The e-mail address is not valid")), phone: text(40), whatsapp: text(40), notes: text(5000),
  status: z.enum(["PROSPECT", "ACTIVE", "ARCHIVED"]).default("ACTIVE"), followUpOn: day, assignedTo: uid, industry: text(), professionsSupplied: text(1000),
});
export type Business = typeof s.employers.$inferSelect & { professionsSupplied?: string | null };
export async function saveBusiness(c: Ctx, kind: Kind, raw: unknown, id?: string, terms?: Omit<PriceInput, "partyType" | "partyId">): Promise<Business> {
  need(c, "partners.edit");
  const { table, party } = KINDS[kind], t = table as typeof s.employers;
  const i = parse(businessInput, raw) as Record<string, unknown>;
  if (kind !== "employers") delete i.industry;
  if (kind !== "recruiters") delete i.professionsSupplied;
  return db.transaction(async (tx) => {
    const [before] = id ? await tx.select().from(t).where(eq(t.id, id)) : [];
    if (id && !before) throw notFound();
    const [b] = id ? await tx.update(t).set(i as Partial<Business>).where(eq(t.id, id)).returning() : await tx.insert(t).values({ ...(i as { name: string }), createdBy: c.user.id }).returning();
    if (before) { const d = diff(before as Record<string, unknown>, i); if (d.changed.length) await audit(tx, c, { action: "BUSINESS_CHANGED", entity: kind, entityId: b.id, summary: `${b.name}: ${d.changed.join(", ")}`, before: d.before, after: d.after }); }
    else await audit(tx, c, { action: "BUSINESS_ADDED", entity: kind, entityId: b.id, summary: b.name, after: b });
    if (terms) await setPrice(c, { ...terms, partyType: party, partyId: b.id }, tx);
    return b as Business;
  });
}
export async function business(c: Ctx, kind: Kind, id: string): Promise<Business> {
  if (c.staff) need(c, "partners.view");
  const t = KINDS[kind].table as typeof s.employers;
  return one(await db.select().from(t).where(eq(t.id, id))) as Business;
}
export async function listBusinesses(c: Ctx, kind: Kind, f: { q?: string; country?: string; status?: string; due?: boolean } = {}) {
  need(c, "partners.view");
  const { table, column } = KINDS[kind], t = table as typeof s.employers;
  return db.select({
    b: t, staff: s.users.name, candidates: sql<number>`(select count(distinct ${s.applications.candidateId})::int from ${s.applications} where ${column} = ${t.id})`,
    active: sql<number>`(select count(distinct ${s.applications.candidateId})::int from ${s.applications} where ${column} = ${t.id} and ${s.applications.stage} not in ('COMPLETED','REJECTED','CANCELLED'))`,
    jobs: kind === "employers" ? sql<number>`(select count(*)::int from ${s.jobs} where ${s.jobs.employerId} = ${t.id} and ${s.jobs.status} = 'OPEN')` : sql<number>`0`,
  }).from(t).leftJoin(s.users, eq(s.users.id, t.assignedTo)).where(and(
    f.status ? eq(t.status, f.status as "ACTIVE") : sql`${t.status} <> 'ARCHIVED'`, f.country ? eq(t.countryCode, f.country) : undefined, f.due ? sql`${t.followUpOn} <= current_date` : undefined,
    f.q?.trim() ? sql`concat_ws(' ', ${t.name}, ${t.contactPerson}, ${t.email}, ${t.city}, ${t.phone}) ilike ${"%" + f.q.trim().replace(/[%_\\]/g, "\\$&") + "%"}` : undefined,
  )).orderBy(asc(t.name)).limit(1000);
}
export const agreementInput = z.object({ title: z.string().trim().min(2, "Enter a title").max(200), status: z.enum(["DRAFT", "ACTIVE", "ENDED"]).default("ACTIVE"), expectedCandidates: opt(z.coerce.number().int().min(1).max(100000)), startsOn: day, endsOn: day, notes: text(5000) });
/** The agreement and its price are saved together. Older candidates keep the price they had. */
export async function saveAgreement(c: Ctx, partyType: Party, partyId: string, raw: unknown, price?: Omit<PriceInput, "partyType" | "partyId">) {
  need(c, "finance.price");
  const i = parse(agreementInput, raw);
  return db.transaction(async (tx) => {
    const [a] = await tx.insert(s.agreements).values({ ...i, partyType, partyId, ref: await nextNumber(tx, "AGR"), createdBy: c.user.id }).returning();
    if (price) await setPrice(c, { ...price, partyType, partyId, agreementId: a.id, effectiveFrom: price.effectiveFrom ?? i.startsOn }, tx);
    await audit(tx, c, { action: "AGREEMENT_SAVED", entity: "agreement", entityId: a.id, summary: `${a.ref} ${a.title}`, after: a });
    return a;
  });
}
export async function pricesOf(c: Ctx, partyType: Party, partyId: string | null) {
  if (partyType === "SUPPLIER") need(c, "finance.costs");
  return db.select({ t: s.priceTerms, service: s.services.name, country: s.services.countryCode, by: s.users.name }).from(s.priceTerms).leftJoin(s.services, eq(s.services.id, s.priceTerms.serviceId)).leftJoin(s.users, eq(s.users.id, s.priceTerms.createdBy))
    .where(and(eq(s.priceTerms.partyType, partyType), partyId ? eq(s.priceTerms.partyId, partyId) : sql`${s.priceTerms.partyId} is null`)).orderBy(sql`${s.priceTerms.endedAt} is not null`, desc(s.priceTerms.effectiveFrom), desc(s.priceTerms.createdAt));
}
export const agreementsOf = (partyType: Party, partyId: string) => db.select().from(s.agreements).where(and(eq(s.agreements.partyType, partyType), eq(s.agreements.partyId, partyId))).orderBy(desc(s.agreements.createdAt));

/* ================= services ================= */
export async function saveService(c: Ctx, raw: unknown, id?: string) {
  need(c, "finance.price");
  const i = parse(z.object({ name: z.string().trim().min(2, "Enter a name").max(200), countryCode: z.string().regex(/^[A-Z]{2}$/, "Choose the country"), departmentId: uid, kind: z.enum(["RECRUITMENT", "VISA", "TOURIST_VISA", "OTHER"]).default("RECRUITMENT"), active: z.boolean().default(true) }), raw);
  const [r] = id ? await db.update(s.services).set(i).where(eq(s.services.id, id)).returning() : await db.insert(s.services).values(i).returning();
  if (!r) throw notFound();
  await audit(db, c, { action: "SERVICE_SAVED", entity: "service", entityId: r.id, summary: r.name, after: r });
  return r;
}

/* ================= jobs ================= */
const CUR = z.enum(["EUR", "ALL", "TND", "USD", "CAD"]);
export const jobInput = z.object({
  employerId: z.uuid("Choose the employer"), title: z.string().trim().min(2, "Enter the job title").max(200), professionId: uid, workers: z.coerce.number().int().min(1).max(10000).default(1),
  destination: z.string().regex(/^[A-Z]{2}$/, "Choose the destination country"), location: text(), nationalities: z.array(z.string().regex(/^[A-Z]{2}$/)).default([]), gender: opt(z.enum(["MALE", "FEMALE"])),
  salary: opt(z.string().regex(/^\d{1,10}(\.\d{1,3})?$/)), salaryCurrency: opt(CUR), workingHours: text(), overtime: text(), accommodation: z.boolean().default(false), meals: z.boolean().default(false), transport: z.boolean().default(false),
  minExperience: opt(z.coerce.number().int().min(0).max(50)), languages: z.array(z.string()).default([]), qualifications: text(2000), contractMonths: opt(z.coerce.number().int().min(1).max(120)), startDate: day, deadline: day, description: text(5000),
  status: z.enum(["REQUESTED", "OPEN", "ON_HOLD", "FILLED", "CLOSED"]).default("OPEN"), assignedTo: uid,
});
export type Job = typeof s.jobs.$inferSelect;
export async function saveJob(c: Ctx, raw: unknown, id?: string): Promise<Job> {
  need(c, "jobs.edit");
  const i = parse(jobInput, raw);
  if (i.salary && !i.salaryCurrency) throw new AppError("Choose the currency of the salary");
  return db.transaction(async (tx) => {
    const [r] = id ? await tx.update(s.jobs).set(i).where(eq(s.jobs.id, id)).returning() : await tx.insert(s.jobs).values({ ...i, ref: await nextNumber(tx, "JOB"), createdBy: c.user.id }).returning();
    if (!r) throw notFound();
    await audit(tx, c, { action: id ? "JOB_CHANGED" : "JOB_ADDED", entity: "job", entityId: r.id, summary: `${r.ref} ${r.title}`, after: r });
    return r;
  });
}
/** An employer with an account asks for workers. We check the request before it becomes an open job. */
export async function requestJob(c: Ctx, raw: object) {
  if (c.user.role !== "EMPLOYER_USER" || !c.user.employerId) throw forbidden();
  const i = parse(jobInput, { ...raw, employerId: c.user.employerId, status: "REQUESTED", assignedTo: null });
  if (i.salary && !i.salaryCurrency) throw new AppError("Choose the currency of the salary");
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(s.jobs).values({ ...i, ref: await nextNumber(tx, "JOB"), createdBy: c.user.id }).returning();
    await audit(tx, c, { action: "JOB_REQUESTED", entity: "job", entityId: r.id, summary: `${r.ref} ${r.title}`, after: r });
    await notify(tx, await usersWith(tx, "jobs.edit"), "An employer asks for workers: {title}", `/jobs/${r.id}`, { title: r.title });
    return r;
  });
}
export async function listJobs(c: Ctx, f: { q?: string; destination?: string; employerId?: string; professionId?: string; status?: string } = {}) {
  need(c, "partners.view");
  return db.select({ j: s.jobs, employer: s.employers.name, profession: s.professions.name, staff: s.users.name, applied: sql<number>`(select count(*)::int from ${s.applications} where ${s.applications.jobId} = ${s.jobs.id})`, placed: sql<number>`(select count(*)::int from ${s.applications} where ${s.applications.jobId} = ${s.jobs.id} and ${s.applications.stage} in ('ARRIVED','COMPLETED'))` })
    .from(s.jobs).innerJoin(s.employers, eq(s.employers.id, s.jobs.employerId)).leftJoin(s.professions, eq(s.professions.id, s.jobs.professionId)).leftJoin(s.users, eq(s.users.id, s.jobs.assignedTo))
    .where(and(f.destination ? eq(s.jobs.destination, f.destination) : undefined, f.employerId ? eq(s.jobs.employerId, f.employerId) : undefined, f.professionId ? eq(s.jobs.professionId, f.professionId) : undefined, f.status ? eq(s.jobs.status, f.status as "OPEN") : undefined,
      f.q?.trim() ? sql`concat_ws(' ', ${s.jobs.title}, ${s.jobs.ref}, ${s.employers.name}, ${s.jobs.location}) ilike ${"%" + f.q.trim().replace(/[%_\\]/g, "\\$&") + "%"}` : undefined)).orderBy(desc(s.jobs.createdAt)).limit(500);
}
export type Match = { candidate: Candidate; name: string; score: number; reasons: string[]; gaps: string[]; alreadyApplied: boolean };
/** Explains every point. Nationality, gender and availability exclude; the rest only ranks. */
export async function matchJob(c: Ctx, jobId: string, limit = 50): Promise<Match[]> {
  need(c, "partners.view");
  const j = one(await db.select().from(s.jobs).where(eq(s.jobs.id, jobId)));
  const list = await db.select({ k: s.candidates, profs: sql<string[]>`coalesce((select json_agg(profession_id) from candidate_professions where candidate_id = candidates.id), '[]')`, applied: sql<boolean>`exists (select 1 from applications a where a.candidate_id = candidates.id and a.job_id = ${jobId})` })
    .from(s.candidates).where(and(candidateScope(c), eq(s.candidates.status, "ACTIVE"), j.nationalities.length ? inArray(s.candidates.nationality, j.nationalities) : undefined, j.gender ? eq(s.candidates.gender, j.gender) : undefined, sql`${s.candidates.availability} is distinct from 'NOT_AVAILABLE'`)).limit(3000);
  return list.map(({ k, profs, applied }) => {
    const reasons: string[] = [], gaps: string[] = []; let score = 0;
    if (j.professionId) { if (k.mainProfessionId === j.professionId) { score += 50; reasons.push("Main profession"); } else if (profs.includes(j.professionId)) { score += 35; reasons.push("Additional profession"); } else gaps.push("Other profession"); }
    if (j.minExperience) { if ((k.yearsExperience ?? 0) >= j.minExperience) { score += 20; reasons.push("Enough experience"); } else gaps.push(k.yearsExperience === null ? "Experience unknown" : "Less experience"); }
    if (j.languages.length) { const ok = j.languages.filter((l) => k.languages.some((x) => x.code === l)); if (ok.length) { score += Math.round((15 * ok.length) / j.languages.length); reasons.push("Language"); } if (ok.length < j.languages.length) gaps.push("Language missing"); }
    if (k.preferredDestination === j.destination) { score += 10; reasons.push("Wants this country"); }
    if (k.availability === "IMMEDIATE") { score += 5; reasons.push("Available now"); }
    return { candidate: k, name: fullName(k), score, reasons, gaps, alreadyApplied: applied };
  }).filter((m) => !j.professionId || m.reasons.some((r) => r.includes("profession"))).sort((a, b) => b.score - a.score).slice(0, limit);
}

/* ================= tasks and calendar ================= */
export const taskInput = z.object({ title: z.string().trim().min(2, "Write what must be done").max(200), detail: text(2000), dueAt: opt(z.coerce.date()), kind: z.enum(["TASK", "APPOINTMENT", "FOLLOW_UP"]).default("TASK"), priority: z.enum(["LOW", "NORMAL", "HIGH"]).default("NORMAL"), assignedTo: uid, candidateId: uid, applicationId: uid, employerId: uid });
export async function saveTask(c: Ctx, raw: unknown, tx?: Tx) {
  if (!c.staff) throw notFound();
  const i = parse(taskInput, raw);
  if (i.candidateId) await candidateInScope(c, i.candidateId);
  if (i.applicationId) i.candidateId = (await applicationInScope(c, i.applicationId)).candidateId;
  const q = tx ?? db, [t] = await q.insert(s.tasks).values({ ...i, assignedTo: i.assignedTo ?? c.user.id, createdBy: c.user.id }).returning();
  await audit(q, c, { action: "TASK_ADDED", entity: "task", entityId: t.id, summary: t.title });
  if (t.assignedTo !== c.user.id) await notify(q, [t.assignedTo], "New task: {title}", "/calendar", { title: t.title });
  return t;
}
export async function closeTask(c: Ctx, id: string, status: "DONE" | "CANCELLED" | "OPEN") {
  const t = one(await db.select().from(s.tasks).where(eq(s.tasks.id, id)));
  if (!c.staff || (t.assignedTo !== c.user.id && t.createdBy !== c.user.id && !can(c, "staff.manage") && !can(c, "candidates.view_all"))) throw notFound();
  await db.update(s.tasks).set({ status, doneAt: status === "DONE" ? new Date() : null }).where(eq(s.tasks.id, id));
  await audit(db, c, { action: `TASK_${status}`, entity: "task", entityId: id, summary: t.title });
}
export function listTasks(c: Ctx, f: { status?: string; mine?: boolean; candidateId?: string; from?: Date; to?: Date } = {}) {
  const own = f.mine || !can(c, "candidates.view_all");
  return db.select({ t: s.tasks, staff: s.users.name, candidate: s.candidates }).from(s.tasks).leftJoin(s.users, eq(s.users.id, s.tasks.assignedTo)).leftJoin(s.candidates, eq(s.candidates.id, s.tasks.candidateId))
    .where(and(own && !f.candidateId ? sql`(${s.tasks.assignedTo} = ${c.user.id} or ${s.tasks.createdBy} = ${c.user.id})` : undefined, f.status ? eq(s.tasks.status, f.status as "OPEN") : undefined, f.candidateId ? eq(s.tasks.candidateId, f.candidateId) : undefined, f.from ? sql`${s.tasks.dueAt} >= ${f.from}` : undefined, f.to ? sql`${s.tasks.dueAt} < ${f.to}` : undefined))
    .orderBy(sql`${s.tasks.dueAt} asc nulls last`, desc(s.tasks.createdAt)).limit(500);
}
export type { Currency };
