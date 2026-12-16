import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, s, type Q, type Tx } from "@/db";
import { HIDDEN } from "@/lib/labels";
import { AppError, audit, can, diff, forbidden, need, nextNumber, notFound, notify, one, randomToken, today, usersWith, type Ctx } from "./core";
import { cancelObligation, chargeApplication, getObligations, recogniseForStage, type MoneyPlan } from "./finance";
import { applicationInScope, candidateInScope, candidateScope } from "./scope";

/* ================= input rules ================= */
const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
const text = (max = 200) => opt(z.string().trim().max(max));
const day = opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"));
const cc = opt(z.string().regex(/^[A-Z]{2}$/));
const uid = opt(z.uuid());
const int = (max: number) => opt(z.coerce.number().int().min(0).max(max));
export const candidateInput = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(100), secondName: text(100), lastName: text(100),
  dateOfBirth: day, placeOfBirth: text(), fatherName: text(), motherName: text(), gender: opt(z.enum(["MALE", "FEMALE"])),
  nationality: cc, residenceCountry: cc, city: text(), address: text(400), phone: text(40), whatsapp: text(40), email: opt(z.email("The e-mail address is not valid").max(200)),
  languages: z.array(z.object({ code: z.string().min(2).max(30), level: z.enum(["BASIC", "GOOD", "FLUENT", "NATIVE"]) })).default([]),
  maritalStatus: opt(z.enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"])), children: int(30),
  passportNo: text(30), passportNationality: cc, passportIssuedOn: day, passportExpiresOn: day, passportIssuingCountry: cc, passportVerified: z.boolean().default(false),
  mainProfessionId: uid, yearsExperience: int(60), experience: text(5000), education: text(2000), certificates: text(2000), skills: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  expectedSalary: opt(z.string().regex(/^\d{1,10}(\.\d{1,3})?$/)), expectedSalaryCurrency: opt(z.enum(["EUR", "ALL", "TND", "USD", "CAD"])),
  availability: opt(z.enum(["IMMEDIATE", "WITHIN_MONTH", "LATER", "NOT_AVAILABLE"])), availableFrom: day, preferredPosition: text(), preferredDestination: cc,
  sourceType: z.enum(["DIRECT", "AGENCY", "RECRUITMENT_COMPANY", "WEBSITE", "STAFF", "OTHER"]).default("DIRECT"), recruiterId: uid, agencyId: uid, departmentId: uid, assignedTo: uid,
  displayName: text(100), shareConsent: z.boolean().default(false), emailConsent: z.boolean().default(false), preferredLocale: z.enum(["en", "ar", "fr", "sq"]).default("en"), notes: text(5000),
});
export type CandidateInput = z.infer<typeof candidateInput>;
export type Candidate = typeof s.candidates.$inferSelect;
export function parse<T extends z.ZodTypeAny>(schema: T, v: unknown): z.infer<T> {
  const r = schema.safeParse(v);
  if (!r.success) { const i = r.error.issues[0]; throw new AppError(/^(Invalid|Too|Unrec)/.test(i.message) ? "Please check the field: {field}" : i.message, 400, { field: i.path.join(".") }); }
  return r.data;
}
export const fullName = (c: Pick<Candidate, "firstName" | "secondName" | "lastName">) => [c.firstName, c.secondName, c.lastName].filter(Boolean).join(" ");
export const normPhone = (p?: string | null) => { const d = (p ?? "").replace(/[٠-٩]/g, (x) => String(x.charCodeAt(0) - 0x660)).replace(/\D/g, "").replace(/^00/, ""); return d.length >= 7 ? d : null; };
export const normPassport = (p?: string | null) => (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") || null;

/* ================= duplicates ================= */
export type DupMatch = { id: string; ref: string; name: string; why: string[]; strong: boolean; visible: boolean };
/** Same passport = certainly the same person. Same phone, e-mail, or name with birth date = probably. */
export async function findDuplicates(c: Ctx, i: { passportNo?: string | null; phone?: string | null; email?: string | null; firstName?: string | null; lastName?: string | null; dateOfBirth?: string | null }, exceptId?: string, q: Q = db): Promise<DupMatch[]> {
  const pass = normPassport(i.passportNo), phone = normPhone(i.phone), mail = i.email?.trim().toLowerCase();
  const w: SQL[] = [];
  if (pass) w.push(sql`passport_norm = ${pass}`);
  if (phone) w.push(sql`right(phone_norm, 9) = ${phone.slice(-9)}`);
  if (mail) w.push(sql`lower(email) = ${mail}`);
  if (i.dateOfBirth && i.firstName) w.push(sql`(date_of_birth = ${i.dateOfBirth} and lower(first_name) = ${i.firstName.trim().toLowerCase()})`);
  if (!w.length) return [];
  const list = await q.select().from(s.candidates).where(and(sql`(${sql.join(w, sql` or `)})`, ne(s.candidates.status, "ARCHIVED"), exceptId ? ne(s.candidates.id, exceptId) : undefined)).limit(10);
  if (!list.length) return [];
  const seen = new Set((await q.select({ id: s.candidates.id }).from(s.candidates).where(and(inArray(s.candidates.id, list.map((x) => x.id)), candidateScope(c)))).map((x) => x.id));
  return list.map((k) => {
    const why = [pass && k.passportNorm === pass && "passport", phone && k.phoneNorm?.slice(-9) === phone.slice(-9) && "phone", mail && k.email?.toLowerCase() === mail && "e-mail", i.dateOfBirth && k.dateOfBirth === i.dateOfBirth && k.firstName.toLowerCase() === i.firstName?.trim().toLowerCase() && "name and birth date"].filter(Boolean) as string[];
    const visible = seen.has(k.id);
    return { id: visible ? k.id : "", ref: visible ? k.ref : "", name: visible ? fullName(k) : "", why, strong: why.includes("passport"), visible };
  });
}

/* ================= candidates ================= */
async function checkLinks(c: Ctx, i: Partial<CandidateInput>) {
  if (i.passportIssuedOn && i.passportExpiresOn && i.passportExpiresOn <= i.passportIssuedOn) throw new AppError("The passport expiry date must be after the issue date");
  if (i.passportVerified && (!i.passportNo || !i.passportExpiresOn)) throw new AppError("Enter the passport number and expiry date before marking it as checked");
  if (i.dateOfBirth && i.dateOfBirth >= today()) throw new AppError("The date of birth is not correct");
  if (i.assignedTo && i.assignedTo !== c.user.id && c.staff && !can(c, "candidates.view_all")) throw new AppError("Only a manager can assign another employee", 403);
}
export async function createCandidate(c: Ctx, raw: unknown, opts: { draft?: "AI" | "AGENCY" | "WEBSITE"; allowSimilar?: boolean; extraction?: unknown; professions?: string[] } = {}, outer?: Tx): Promise<Candidate> {
  if (c.staff) need(c, "candidates.edit"); else if (c.user.role !== "AGENCY_USER" || !c.user.agencyId) throw forbidden();
  const i = parse(candidateInput, raw);
  if (!c.staff) Object.assign(i, { agencyId: c.user.agencyId, sourceType: "AGENCY", recruiterId: null, assignedTo: null, notes: null, passportVerified: false, departmentId: null });
  await checkLinks(c, i);
  const dup = await findDuplicates(c, i);
  if (dup.some((d) => d.strong)) {
    if (dup.some((d) => d.strong && d.visible)) throw new AppError("This passport number already belongs to {ref}", 409, { ref: dup.find((d) => d.strong)!.ref });
    await notify(db, await usersWith(db, "candidates.archive"), "{who} tried to add a passport that already exists", "/candidates", { who: c.label });
    throw new AppError("This person is already registered. The manager was informed", 409);
  }
  if (dup.length && !opts.allowSimilar) throw new AppError("A similar candidate exists ({ref}). Open that file, or confirm that this is another person", 409, { ref: dup.map((d) => (d.visible ? `${d.ref} ${d.name}` : "—")).join(", ") });
  const run = async (tx: Tx) => {
    const draft = opts.draft;
    const [k] = await tx.insert(s.candidates).values({
      ...i, ref: await nextNumber(tx, "GB"), phoneNorm: normPhone(i.phone), passportNorm: normPassport(i.passportNo), unsubToken: randomToken(24), shareConsentAt: i.shareConsent ? new Date() : null,
      assignedTo: i.assignedTo ?? (c.staff ? c.user.id : null), status: draft ? "DRAFT" : "ACTIVE", draftOrigin: draft ?? null, extraction: opts.extraction ?? null, createdBy: c.user.id,
    }).returning();
    const profs = [...new Set([i.mainProfessionId, ...(opts.professions ?? [])].filter((x): x is string => !!x))];
    if (profs.length) await tx.insert(s.candidateProfessions).values(profs.map((professionId) => ({ candidateId: k.id, professionId })));
    await audit(tx, c, { action: draft ? "CANDIDATE_DRAFTED" : "CANDIDATE_ADDED", entity: "candidate", entityId: k.id, summary: `${k.ref} ${fullName(k)}`, after: k });
    if (draft) await notify(tx, [...(await usersWith(tx, "applications.edit")).filter((x) => x !== c.user.id)].slice(0, 20), "New candidate {ref} waits for review", `/candidates/${k.id}`, { ref: k.ref });
    else if (k.assignedTo !== c.user.id) await notify(tx, [k.assignedTo], "Candidate {ref} was assigned to you", `/candidates/${k.id}`, { ref: k.ref });
    return k;
  };
  return outer ? run(outer) : db.transaction(run);
}
export async function updateCandidate(c: Ctx, id: string, raw: unknown, opts: { version?: number; professions?: string[] } = {}): Promise<Candidate> {
  const before = await candidateInScope(c, id);
  // An agency may correct its own file until we accepted it. Our internal fields never change that way.
  if (!c.staff) {
    if (c.user.role !== "AGENCY_USER" || before.status !== "DRAFT") throw forbidden();
    raw = { ...(raw as object), agencyId: before.agencyId, sourceType: before.sourceType, recruiterId: before.recruiterId, assignedTo: before.assignedTo, notes: before.notes, passportVerified: before.passportVerified, departmentId: before.departmentId };
  } else need(c, "candidates.edit");
  const no = (raw as { passportNo?: unknown }).passportNo;
  if (no === HIDDEN) raw = { ...(raw as object), passportNo: before.passportNo };
  else if (typeof no === "string" && no.includes(HIDDEN[0])) throw new AppError("Type the complete passport number");
  const i = parse(candidateInput, { ...Object.fromEntries(Object.keys(candidateInput.shape).map((k) => [k, (before as Record<string, unknown>)[k]])), ...(raw as object) });
  await checkLinks(c, i.assignedTo === before.assignedTo ? { ...i, assignedTo: null } : i);
  if (opts.version && opts.version !== before.version) throw new AppError("Someone else changed this file. Reload the page and try again", 409);
  const dup = (await findDuplicates(c, { passportNo: i.passportNo }, id)).find((d) => d.strong);
  if (dup) throw new AppError(c.staff || dup.visible ? "This passport number already belongs to another candidate" : "This person is already registered. The manager was informed", 409);
  const d = diff(before as unknown as Record<string, unknown>, i as unknown as Record<string, unknown>);
  return db.transaction(async (tx) => {
    if (opts.professions) {
      await tx.delete(s.candidateProfessions).where(eq(s.candidateProfessions.candidateId, id));
      const profs = [...new Set([i.mainProfessionId, ...opts.professions].filter((x): x is string => !!x))];
      if (profs.length) await tx.insert(s.candidateProfessions).values(profs.map((professionId) => ({ candidateId: id, professionId })));
    }
    const [k] = await tx.update(s.candidates).set({ ...i, phoneNorm: normPhone(i.phone), passportNorm: normPassport(i.passportNo), version: before.version + 1, updatedAt: new Date(), shareConsentAt: i.shareConsent ? (before.shareConsentAt ?? new Date()) : null, unsubscribedAt: i.emailConsent && !before.emailConsent ? null : before.unsubscribedAt }).where(and(eq(s.candidates.id, id), eq(s.candidates.version, before.version))).returning();
    if (!k) throw new AppError("Someone else changed this file. Reload the page and try again", 409);
    if (d.changed.length) await audit(tx, c, { action: "CANDIDATE_CHANGED", entity: "candidate", entityId: id, summary: `${k.ref}: ${d.changed.join(", ")}`, before: d.before, after: d.after });
    if (i.assignedTo !== before.assignedTo) await notify(tx, [i.assignedTo === c.user.id ? null : i.assignedTo], "Candidate {ref} was assigned to you", `/candidates/${id}`, { ref: k.ref });
    return k;
  });
}
export async function setCandidateStatus(c: Ctx, id: string, to: "ACTIVE" | "ARCHIVED", reason?: string) {
  const k = await candidateInScope(c, id);
  if (k.status === "DRAFT" && to === "ACTIVE") need(c, "candidates.edit"); else need(c, "candidates.archive");
  if (to === "ARCHIVED" && !reason?.trim()) throw new AppError("Please write the reason");
  if (to === "ARCHIVED" && (await getObligations(db, sql`v.candidate_id = ${id} and v.balance <> 0 and v.status = 'ACTIVE'`)).length) throw new AppError("This candidate still has open money. Settle or cancel it first");
  if (k.status === "ARCHIVED" && (await findDuplicates(c, { passportNo: k.passportNo }, id)).some((d) => d.strong)) throw new AppError("This passport number already belongs to another candidate", 409);
  await db.transaction(async (tx) => {
    await tx.update(s.candidates).set({ status: to, archivedAt: to === "ARCHIVED" ? new Date() : null, archiveReason: to === "ARCHIVED" ? reason!.trim() : null, updatedAt: new Date(), ...(k.status === "DRAFT" && !k.assignedTo ? { assignedTo: c.user.id } : {}) }).where(eq(s.candidates.id, id));
    await audit(tx, c, { action: to === "ARCHIVED" ? "CANDIDATE_ARCHIVED" : k.status === "DRAFT" ? "CANDIDATE_ACCEPTED" : "CANDIDATE_RESTORED", entity: "candidate", entityId: id, summary: `${k.ref} ${fullName(k)}`, after: { reason } });
  });
}
export type CandidateFilter = { q?: string; nationality?: string; residence?: string; destination?: string; preferred?: string; professionId?: string; stage?: string; language?: string; agencyId?: string; recruiterId?: string; employerId?: string; staffId?: string; departmentId?: string; availability?: string; source?: string; status?: string; missing?: string; money?: string; page?: number; size?: number; ids?: string[] };
export function candidateWhere(c: Ctx, f: CandidateFilter): SQL {
  const k = s.candidates, w: (SQL | undefined)[] = [candidateScope(c), eq(k.status, (f.status as "ACTIVE") || "ACTIVE")];
  const app = (x: SQL) => sql`exists (select 1 from applications a where a.candidate_id = ${k.id} and ${x})`;
  for (const word of (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6)) {
    const like = `%${word.replace(/[%_\\]/g, "\\$&")}%`, d = normPhone(word), p = normPassport(word);
    w.push(or(sql`concat_ws(' ', ${k.firstName}, ${k.secondName}, ${k.lastName}) ilike ${like}`, sql`${k.ref} ilike ${like}`, sql`${k.email} ilike ${like}`, d ? sql`${k.phoneNorm} like ${"%" + d + "%"}` : undefined, p && p.length >= 5 ? eq(k.passportNorm, p) : undefined, app(sql`a.ref ilike ${like}`)));
  }
  if (f.ids) w.push(f.ids.length ? inArray(k.id, f.ids) : sql`false`);
  if (f.nationality) w.push(eq(k.nationality, f.nationality));
  if (f.residence) w.push(eq(k.residenceCountry, f.residence));
  if (f.destination) w.push(app(sql`a.destination = ${f.destination}`));
  if (f.preferred) w.push(eq(k.preferredDestination, f.preferred));
  if (f.professionId) w.push(sql`exists (select 1 from candidate_professions cp where cp.candidate_id = ${k.id} and cp.profession_id = ${f.professionId})`);
  if (f.stage) w.push(app(sql`a.stage = ${f.stage} ${f.destination ? sql`and a.destination = ${f.destination}` : sql``}`));
  if (f.language) w.push(sql`${k.languages} @> ${JSON.stringify([{ code: f.language }])}::jsonb`);
  if (f.agencyId) w.push(or(eq(k.agencyId, f.agencyId), app(sql`a.agency_id = ${f.agencyId}`)));
  if (f.recruiterId) w.push(or(eq(k.recruiterId, f.recruiterId), app(sql`a.recruiter_id = ${f.recruiterId}`)));
  if (f.employerId) w.push(app(sql`a.employer_id = ${f.employerId}`));
  if (f.staffId) w.push(eq(k.assignedTo, f.staffId));
  if (f.departmentId) w.push(eq(k.departmentId, f.departmentId));
  if (f.availability) w.push(eq(k.availability, f.availability as "LATER"));
  if (f.source) w.push(eq(k.sourceType, f.source as "DIRECT"));
  if (f.missing) w.push(sql`not exists (select 1 from documents d where d.candidate_id = ${k.id} and d.category = ${f.missing} and d.removed_at is null and d.status <> 'REJECTED')`);
  if (f.money === "open") w.push(sql`exists (select 1 from v_obligations v where v.candidate_id = ${k.id} and v.direction = 'IN' and v.balance > 0)`);
  if (f.money === "paid") w.push(sql`exists (select 1 from v_obligations v where v.candidate_id = ${k.id} and v.direction = 'IN' and v.pay_status = 'PAID') and not exists (select 1 from v_obligations v where v.candidate_id = ${k.id} and v.direction = 'IN' and v.balance > 0)`);
  return and(...w)!;
}
export async function listCandidates(c: Ctx, f: CandidateFilter) {
  const where = candidateWhere(c, f), size = Math.min(f.size ?? 25, 5000), page = Math.max(1, f.page ?? 1);
  const [list, [{ n }]] = await Promise.all([
    db.select({
      k: s.candidates, profession: s.professions.name, staff: s.users.name, agency: s.agencies.name, recruiter: s.recruiters.name, agencyLogo: s.agencies.logoDocId, recruiterLogo: s.recruiters.logoDocId,
      apps: sql<{ id: string; ref: string; destination: string; stage: string; employer: string | null; employer_logo: string | null; resume_stage: string | null }[]>`coalesce((select json_agg(json_build_object('id', a.id, 'ref', a.ref, 'destination', a.destination, 'stage', a.stage, 'resume_stage', a.resume_stage, 'employer', e.name, 'employer_logo', e.logo_doc_id) order by a.created_at desc) from applications a left join employers e on e.id = a.employer_id where a.candidate_id = ${s.candidates.id}), '[]')`,
      money: sql<{ currency: string; balance: string; settled: string }[]>`coalesce((select json_agg(x) from (select v.currency, sum(v.balance)::text as balance, sum(v.settled)::text as settled from v_obligations v where v.candidate_id = ${s.candidates.id} and v.direction = 'IN' group by v.currency) x), '[]')`,
    }).from(s.candidates).leftJoin(s.professions, eq(s.professions.id, s.candidates.mainProfessionId)).leftJoin(s.users, eq(s.users.id, s.candidates.assignedTo)).leftJoin(s.agencies, eq(s.agencies.id, s.candidates.agencyId)).leftJoin(s.recruiters, eq(s.recruiters.id, s.candidates.recruiterId))
      .where(where).orderBy(desc(s.candidates.createdAt)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(s.candidates).where(where),
  ]);
  return { list, total: n, page, pages: Math.max(1, Math.ceil(n / size)) };
}
export const REQUIRED_DOCS = ["PHOTO", "PASSPORT", "CV"] as const;
export async function missingFor(q: Q, k: Candidate) {
  const have = new Set((await q.select({ c: s.documents.category }).from(s.documents).where(and(eq(s.documents.candidateId, k.id), sql`${s.documents.removedAt} is null`, ne(s.documents.status, "REJECTED")))).map((x) => x.c));
  const docs = REQUIRED_DOCS.filter((d) => !have.has(d)) as string[];
  const fields = ([["dateOfBirth", "Date of birth"], ["nationality", "Nationality"], ["phone", "Phone"], ["passportNo", "Passport number"], ["passportExpiresOn", "Passport expiry date"], ["mainProfessionId", "Main profession"]] as const).filter(([f]) => !k[f]).map(([, l]) => l as string);
  return { docs, fields };
}

/* ================= applications ================= */
export const applicationInput = z.object({
  destination: z.string().regex(/^[A-Z]{2}$/, "Choose the destination country"), serviceId: uid, jobId: uid, employerId: uid, agencyId: uid, recruiterId: uid, professionId: uid, assignedTo: uid,
  payer: z.enum(["CANDIDATE", "AGENCY", "SPLIT"]).default("CANDIDATE"), idempotencyKey: opt(z.string().min(8).max(100)),
});
export async function createApplication(c: Ctx, candidateId: string, raw: unknown, plan: MoneyPlan = {}, outer?: Tx) {
  const k = await candidateInScope(c, candidateId, outer);
  if (c.staff) need(c, "applications.edit"); else if (c.user.role !== "AGENCY_USER") throw forbidden();
  if (k.status === "ARCHIVED") throw new AppError("This candidate is archived");
  const i = parse(applicationInput, raw);
  if (!c.staff) Object.assign(i, { agencyId: c.user.agencyId, recruiterId: null, employerId: null, assignedTo: null, payer: "AGENCY" });
  const run = async (tx: Tx) => {
    if (i.jobId) {
      const j = one(await tx.select().from(s.jobs).where(eq(s.jobs.id, i.jobId)));
      if (c.staff && i.employerId && i.employerId !== j.employerId) throw new AppError("This job belongs to another employer");
      if (j.destination !== i.destination) throw new AppError("This job is in another country");
      if (j.status !== "OPEN") throw new AppError("This job is not open");
      i.employerId = j.employerId; i.professionId ??= j.professionId;
    }
    if (i.serviceId) { const v = one(await tx.select().from(s.services).where(eq(s.services.id, i.serviceId))); if (v.countryCode !== i.destination) throw new AppError("This service is for another country"); }
    if (i.idempotencyKey) { const [old] = await tx.select().from(s.applications).where(and(eq(s.applications.idempotencyKey, i.idempotencyKey), eq(s.applications.candidateId, candidateId))); if (old) return old; }
    await tx.select({ id: s.candidates.id }).from(s.candidates).where(eq(s.candidates.id, candidateId)).for("update");
    const same = (await tx.select().from(s.applications).where(and(eq(s.applications.candidateId, candidateId), eq(s.applications.destination, i.destination)))).find((a) => !["REJECTED", "CANCELLED", "COMPLETED"].includes(a.stage) && (a.employerId ?? null) === (i.employerId ?? null) && (a.jobId ?? null) === (i.jobId ?? null) && (a.serviceId ?? null) === (i.serviceId ?? null));
    if (same) throw new AppError("The same application is already open ({ref})", 409, { ref: same.ref });
    const [a] = await tx.insert(s.applications).values({ ...i, candidateId, ref: await nextNumber(tx, "APP"), agencyId: i.agencyId ?? k.agencyId, recruiterId: c.staff ? (i.recruiterId ?? k.recruiterId) : k.recruiterId, professionId: i.professionId ?? k.mainProfessionId, assignedTo: i.assignedTo ?? k.assignedTo ?? (c.staff ? c.user.id : null), stage: "NEW", createdBy: c.user.id }).returning();
    await tx.insert(s.stageHistory).values({ applicationId: a.id, toStage: "NEW", byUser: c.user.id, byLabel: c.label });
    await chargeApplication(tx, c, a, plan);
    await audit(tx, c, { action: "APPLICATION_CREATED", entity: "application", entityId: a.id, summary: `${a.ref} ${k.ref} → ${a.destination}`, after: a });
    await notify(tx, c.staff ? [a.assignedTo === c.user.id ? null : a.assignedTo] : [a.assignedTo, ...(await usersWith(tx, "applications.edit")).slice(0, 20)], "New application {ref}", `/candidates/${candidateId}?tab=applications`, { ref: a.ref });
    return a;
  };
  return outer ? run(outer) : db.transaction(run);
}
/** Links added later (an employer, an agency…). A party with money history is not swapped silently. */
export async function updateApplication(c: Ctx, id: string, raw: unknown, plan: MoneyPlan = {}) {
  need(c, "applications.edit");
  const a = await applicationInScope(c, id);
  const i = parse(applicationInput.omit({ idempotencyKey: true }), { ...a, ...(raw as object) });
  if (i.destination !== a.destination) throw new AppError("Another country is another application. Add a new one");
  if (i.assignedTo !== a.assignedTo && i.assignedTo !== c.user.id && !can(c, "candidates.view_all")) throw new AppError("Only a manager can assign another employee", 403);
  return db.transaction(async (tx) => {
    if (i.jobId) { const j = one(await tx.select().from(s.jobs).where(eq(s.jobs.id, i.jobId))); if (j.destination !== i.destination) throw new AppError("This job is in another country"); i.employerId = j.employerId; }
    const money = await getObligations(tx, sql`v.application_id = ${id} and v.status = 'ACTIVE' and v.category in ('SERVICE','RECRUITMENT_COST','EMPLOYER_FEE')`);
    const changes: [boolean, (o: (typeof money)[number]) => boolean][] = [
      [i.serviceId !== a.serviceId, () => true], [i.payer !== a.payer, (o) => o.category === "SERVICE"], [i.agencyId !== a.agencyId, (o) => o.partyType === "AGENCY"],
      [i.recruiterId !== a.recruiterId, (o) => o.partyType === "SUPPLIER"], [i.employerId !== a.employerId, (o) => o.partyType === "EMPLOYER"],
    ];
    const stale = money.filter((o) => changes.some(([ch, hit]) => ch && hit(o)));
    if (stale.length) {
      if (!can(c, "finance.price")) throw new AppError("Money is already agreed on this application. Ask the manager to change it", 403);
      if (stale.some((o) => o.settled !== "0.000" && Number(o.settled) !== 0)) throw new AppError("Money was already paid on this application. Refund or reverse it first");
      for (const o of stale) await cancelObligation(c, o.id, "The application changed", tx);
    }
    const [n] = await tx.update(s.applications).set({ ...i, updatedAt: new Date() }).where(eq(s.applications.id, id)).returning();
    await chargeApplication(tx, c, n, plan);
    const d = diff(a as unknown as Record<string, unknown>, i as unknown as Record<string, unknown>);
    await audit(tx, c, { action: "APPLICATION_CHANGED", entity: "application", entityId: id, summary: `${a.ref}: ${d.changed.join(", ")}`, before: d.before, after: d.after });
    return n;
  });
}
export const stageList = (q: Q = db) => q.select().from(s.stages).orderBy(asc(s.stages.sort));
const NEEDS_REASON = ["REJECTED", "CANCELLED", "ON_HOLD", "MISSING_INFO"];
/** The only way a stage changes. Every move adds one permanent line to the history. */
export async function moveStage(c: Ctx | { label: string; system: true }, id: string, to: string, note?: string | null, outer?: Tx, seenStage?: string) {
  const person = "user" in c ? c : null;
  if (person) { need(person, "applications.edit"); await applicationInScope(person, id); }
  const run = async (tx: Tx) => {
    const a = one(await tx.select().from(s.applications).where(eq(s.applications.id, id)).for("update"));
    if (seenStage && seenStage !== a.stage) throw new AppError("Someone else moved this application. Reload the page", 409);
    if (a.stage === to) throw new AppError("The application is already at this stage");
    const st = new Map((await stageList(tx)).map((x) => [x.code, x])), target = st.get(to), from = st.get(a.stage)!;
    if (!target || !target.active) throw new AppError("This stage does not exist");
    const back = target.kind === "MAIN" && target.sort < (from.kind === "MAIN" ? from.sort : (st.get(a.resumeStage ?? "NEW")?.sort ?? 0));
    if ((NEEDS_REASON.includes(to) || back || ["REJECTED", "CANCELLED", "COMPLETED"].includes(a.stage)) && !note?.trim()) throw new AppError("Please write the reason");
    await tx.update(s.applications).set({ stage: to, resumeStage: target.kind === "SIDE" ? (from.kind === "MAIN" ? a.stage : a.resumeStage) : null, updatedAt: new Date() }).where(eq(s.applications.id, id));
    await tx.insert(s.stageHistory).values({ applicationId: id, fromStage: a.stage, toStage: to, byUser: person?.user.id ?? null, byLabel: c.label, note: note?.trim() || null });
    await recogniseForStage(tx, id, to);
    if (to === "CANCELLED" || to === "REJECTED") {
      // Nothing paid yet: the agreed amounts end here. Something paid: accounting decides (refund or keep).
      const open = await getObligations(tx, sql`v.application_id = ${id} and v.status = 'ACTIVE' and v.category in ('SERVICE','RECRUITMENT_COST','EMPLOYER_FEE')`);
      let keep = false;
      for (const o of open) {
        const inv = await tx.select({ id: s.invoices.id }).from(s.invoiceLines).innerJoin(s.invoices, eq(s.invoices.id, s.invoiceLines.invoiceId)).where(and(eq(s.invoiceLines.obligationId, o.id), inArray(s.invoices.status, ["DRAFT", "ISSUED"])));
        if (Number(o.settled) === 0 && Number(o.pending) === 0 && !inv.length) await cancelObligation((person ?? { user: { id: null }, label: c.label }) as unknown as Ctx, o.id, note!.trim(), tx); else keep = true;
      }
      if (keep) await notify(tx, await usersWith(tx, "finance.adjust"), "Application {ref} ended with money already paid", `/candidates/${a.candidateId}?tab=money`, { ref: a.ref });
    }
    await audit(tx, person ?? { label: c.label }, { action: "STAGE_CHANGED", entity: "application", entityId: id, summary: `${a.ref}: ${a.stage} → ${to}`, before: { stage: a.stage }, after: { stage: to, note } });
    const portal = await tx.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.status, "ACTIVE"), or(eq(s.users.candidateId, a.candidateId), a.agencyId ? eq(s.users.agencyId, a.agencyId) : undefined)));
    await notify(tx, portal.map((p) => p.id), "Application {ref} moved to: {stage}", "/portal", { ref: a.ref, stage: target.name });
    if (a.assignedTo && a.assignedTo !== person?.user.id) await notify(tx, [a.assignedTo], "Application {ref} moved to: {stage}", `/candidates/${a.candidateId}?tab=applications`, { ref: a.ref, stage: target.name });
    return { ...a, stage: to };
  };
  return outer ? run(outer) : db.transaction(run);
}
export async function applicationDetail(c: Ctx, id: string) {
  const a = await applicationInScope(c, id);
  const [history, interviews, procedures] = await Promise.all([
    db.select().from(s.stageHistory).where(eq(s.stageHistory.applicationId, id)).orderBy(desc(s.stageHistory.at), desc(s.stageHistory.id)),
    db.select().from(s.interviews).where(eq(s.interviews.applicationId, id)).orderBy(desc(s.interviews.createdAt)),
    db.select().from(s.procedures).where(eq(s.procedures.applicationId, id)).orderBy(asc(s.procedures.createdAt)),
  ]);
  return { application: a, history, interviews, procedures };
}
export const interviewInput = z.object({ startsAt: opt(z.coerce.date()), mode: z.enum(["VIDEO", "PHONE", "IN_PERSON"]).default("VIDEO"), location: text(300), status: z.enum(["REQUESTED", "SCHEDULED", "PASSED", "FAILED", "CANCELLED"]).default("SCHEDULED"), note: text(1000) });
export async function saveInterview(c: Ctx, applicationId: string, raw: unknown, id?: string) {
  need(c, "applications.edit");
  const a = await applicationInScope(c, applicationId), i = parse(interviewInput, raw);
  if (i.status === "SCHEDULED" && !i.startsAt) throw new AppError("Choose the date and time");
  return db.transaction(async (tx) => {
    const [old] = id ? await tx.select().from(s.interviews).where(and(eq(s.interviews.id, id), eq(s.interviews.applicationId, applicationId))).for("update") : [];
    if (id && !old) throw notFound();
    const moved = !!old?.startsAt && !!i.startsAt && old.startsAt.getTime() !== new Date(i.startsAt).getTime();
    const [r] = id ? await tx.update(s.interviews).set({ ...i, rescheduled: (old?.rescheduled ?? 0) + (moved ? 1 : 0) }).where(and(eq(s.interviews.id, id), eq(s.interviews.applicationId, applicationId))).returning() : await tx.insert(s.interviews).values({ ...i, applicationId, createdBy: c.user.id }).returning();
    if (!r) throw notFound();
    await audit(tx, c, { action: "INTERVIEW_SAVED", entity: "application", entityId: applicationId, summary: `${a.ref}: ${r.status}${moved ? " (rescheduled)" : ""}`, before: old ?? null, after: r });
    return r;
  });
}
export const procedureInput = z.object({ kind: z.enum(["CONTRACT", "WORK_PERMIT", "EMBASSY", "VISA", "TRAVEL"]), status: z.enum(["PREPARING", "SUBMITTED", "APPROVED", "REJECTED", "DONE"]).default("PREPARING"), reference: text(100), happensOn: day, expiresOn: day, note: text(1000) });
export async function saveProcedure(c: Ctx, applicationId: string, raw: unknown, id?: string) {
  need(c, "applications.edit");
  const a = await applicationInScope(c, applicationId), i = parse(procedureInput, raw);
  return db.transaction(async (tx) => {
    const [r] = id ? await tx.update(s.procedures).set({ ...i, updatedAt: new Date() }).where(and(eq(s.procedures.id, id), eq(s.procedures.applicationId, applicationId))).returning() : await tx.insert(s.procedures).values({ ...i, applicationId, createdBy: c.user.id }).returning();
    if (!r) throw notFound();
    await audit(tx, c, { action: "PROCEDURE_SAVED", entity: "application", entityId: applicationId, summary: `${a.ref}: ${r.kind} ${r.status}`, after: r });
    return r;
  });
}
