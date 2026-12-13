import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, s } from "@/db";
import type { Permission } from "@/lib/perms";
import { CURRENCIES, parseAmount } from "@/lib/money";
import { AppError, audit, can, contextFor, forbidden, isUuid, notFound, one, sha256, toAppError, type Ctx } from "./core";
import { listBusinesses, listJobs, listTasks, matchJob, saveTask, type Kind } from "./business";
import { byCurrency, candidateAccount, recordPayment } from "./finance";
import { contact, contactsOf } from "./mail";
import { createApplication, createCandidate, fullName, listCandidates, missingFor, moveStage, stageList, updateCandidate } from "./people";
import { cashFlow, openBalances, outstanding, profitAndLoss, rangeOf, recruitmentStats } from "./reports";
import { candidateInScope } from "./scope";
import { createShareLink, reviewQueue } from "./sharing";

/**
 * The only doors the AI assistant and the MCP server have. Each one calls the same service as the screens, as the signed-in person,
 * so it can never see or do more than that person. READ answers; SAFE adds a draft or a note; CONFIRM only prepares the action and
 * waits until the person presses Confirm in the CRM. Confirming payments, issuing invoices, sending campaigns, deleting and SQL do not exist here.
 */
export type ToolKind = "READ" | "SAFE" | "CONFIRM";
type Tool<T extends z.ZodTypeAny = z.ZodTypeAny> = { name: string; description: string; kind: ToolKind; any: Permission[]; input: T; run: (c: Ctx, i: z.infer<T>) => Promise<unknown>; summary?: (c: Ctx, i: z.infer<T>) => Promise<string> };
const tool = <T extends z.ZodTypeAny>(t: Tool<T>) => t as unknown as Tool;

const uid = z.uuid(), cc = z.string().regex(/^[A-Z]{2}$/).describe("Two-letter country code, for example IT, DE, AL, CA, TN");
const who = async (c: Ctx, id: string) => { const k = await candidateInScope(c, id); return `${k.ref} ${fullName(k)}`; };
const appName = async (c: Ctx, id: string) => { const [a] = isUuid(id) ? await db.select().from(s.applications).where(eq(s.applications.id, id)) : []; if (!a) throw notFound(); return { a, name: await who(c, a.candidateId) }; };

export const TOOLS: Tool[] = [
  tool({
    name: "search_candidates", kind: "READ", any: ["candidates.edit", "candidates.view_all"], description: "Find candidates by name, reference, phone or filters. Returns a short list with the total count.",
    input: z.object({ text: z.string().optional(), nationality: cc.optional(), destination: cc.optional().describe("Country of an application"), profession: z.string().optional().describe("Profession name in English"), stage: z.string().optional().describe("Stage code, see list_stages"), open_money: z.boolean().optional().describe("Only people who still owe money"), limit: z.number().optional() }),
    run: async (c, i) => {
      const [p] = i.profession ? await db.select().from(s.professions).where(sql`lower(${s.professions.name}) = ${i.profession.toLowerCase()}`) : [];
      if (i.profession && !p) return { total: 0, note: `There is no profession called "${i.profession}" in the list.` };
      const r = await listCandidates(c, { q: i.text, nationality: i.nationality, destination: i.destination, professionId: p?.id, stage: i.stage, money: i.open_money ? "open" : undefined, size: Math.min(Math.max(i.limit ?? 15, 1), 50) });
      return { total: r.total, candidates: r.list.map((x) => ({ id: x.k.id, ref: x.k.ref, name: fullName(x.k), nationality: x.k.nationality, profession: x.profession, years: x.k.yearsExperience, staff: x.staff, applications: x.apps.map((a) => ({ id: a.id, ref: a.ref, destination: a.destination, stage: a.stage, employer: a.employer })) })) };
    },
  }),
  tool({
    name: "get_candidate", kind: "READ", any: ["candidates.edit", "candidates.view_all"], description: "One candidate: profile, what is missing, applications and the last contacts. The passport number is never returned.",
    input: z.object({ candidate_id: uid }),
    run: async (c, i) => {
      const k = await candidateInScope(c, i.candidate_id);
      const [miss, apps, talks, [prof]] = await Promise.all([missingFor(db, k), db.select().from(s.applications).where(eq(s.applications.candidateId, k.id)), contactsOf({ candidateId: k.id }), k.mainProfessionId ? db.select().from(s.professions).where(eq(s.professions.id, k.mainProfessionId)) : Promise.resolve([])]);
      return {
        id: k.id, ref: k.ref, name: fullName(k), status: k.status, date_of_birth: k.dateOfBirth, nationality: k.nationality, city: k.city, phone: k.phone, email: k.email, profession: prof?.name ?? null, years_experience: k.yearsExperience, skills: k.skills, languages: k.languages,
        availability: k.availability, preferred_destination: k.preferredDestination, passport: { number_recorded: !!k.passportNo, expires_on: k.passportExpiresOn, checked_by_staff: k.passportVerified }, agreed_to_be_shared: k.shareConsent, missing_documents: miss.docs, missing_information: miss.fields,
        applications: apps.map((a) => ({ id: a.id, ref: a.ref, destination: a.destination, stage: a.stage })), last_contacts: talks.slice(0, 5).map((x) => ({ at: x.m.createdAt, channel: x.m.channel, subject: x.m.subject })), preferred_language: k.preferredLocale,
      };
    },
  }),
  tool({
    name: "candidate_money", kind: "READ", any: ["candidates.edit", "finance.view"], description: "What one candidate owes and paid, per currency. Costs and profit appear only for people allowed to see them.",
    input: z.object({ candidate_id: uid }),
    run: async (c, i) => { const a = await candidateAccount(c, i.candidate_id); return { owed_to_us: byCurrency(a.obligations.filter((o) => o.direction === "IN")), ...(a.costs ? { owed_by_us: byCurrency(a.obligations.filter((o) => o.direction === "OUT")), profit: a.profit } : {}), prices_not_set: a.missing.map((m) => `${m.ref}: ${m.party}`), payments: a.payments.slice(0, 20).map((p) => ({ number: p.number, receipt: p.receipt_no, direction: p.direction, amount: p.amount, currency: p.currency, date: p.paid_on, status: p.status })) }; },
  }),
  tool({ name: "list_stages", kind: "READ", any: ["candidates.edit", "applications.edit", "candidates.view_all"], description: "The recruitment stages in order, with their codes.", input: z.object({}), run: async () => (await stageList()).filter((x) => x.active).map((x) => ({ code: x.code, name: x.name, kind: x.kind })) }),
  tool({
    name: "search_companies", kind: "READ", any: ["partners.view"], description: "Find employers, agencies or recruitment companies (three separate registers).",
    input: z.object({ register: z.enum(["employers", "agencies", "recruiters"]), text: z.string().optional(), country: cc.optional() }),
    run: async (c, i) => (await listBusinesses(c, i.register as Kind, { q: i.text, country: i.country })).slice(0, 30).map((x) => ({ id: x.b.id, name: x.b.name, country: x.b.countryCode, city: x.b.city, contact: x.b.contactPerson, candidates: x.candidates, active: x.active, open_jobs: x.jobs })),
  }),
  tool({ name: "list_jobs", kind: "READ", any: ["partners.view"], description: "Jobs (worker requests from employers).", input: z.object({ text: z.string().optional(), destination: cc.optional(), status: z.enum(["REQUESTED", "OPEN", "ON_HOLD", "FILLED", "CLOSED"]).optional() }), run: async (c, i) => (await listJobs(c, { q: i.text, destination: i.destination, status: i.status })).slice(0, 40).map((x) => ({ id: x.j.id, ref: x.j.ref, title: x.j.title, employer: x.employer, employer_id: x.j.employerId, destination: x.j.destination, workers: x.j.workers, applied: x.applied, status: x.j.status })) }),
  tool({ name: "match_job", kind: "READ", any: ["partners.view"], description: "Candidates who fit a job, with the reasons and the gaps.", input: z.object({ job_id: uid }), run: async (c, i) => (await matchJob(c, i.job_id, 15)).map((m) => ({ id: m.candidate.id, ref: m.candidate.ref, name: m.name, score: m.score, reasons: m.reasons, gaps: m.gaps, already_applied: m.alreadyApplied })) }),
  tool({ name: "recruitment_summary", kind: "READ", any: ["candidates.edit", "candidates.view_all"], description: "Counts of people and applications by stage, destination and nationality.", input: z.object({ destination: cc.optional(), nationality: cc.optional() }), run: (c, i) => recruitmentStats(c, i) }),
  tool({
    name: "finance_summary", kind: "READ", any: ["finance.view"], description: "Money received and paid, profit and loss, and open balances of a period. Never adds different currencies together.",
    input: z.object({ period: z.enum(["day", "week", "month", "year"]) }),
    run: async (c, i) => { if (!can(c, "finance.costs")) throw forbidden(); const r = rangeOf(i.period); return { range: r, cash: await cashFlow(r), profit_and_loss: await profitAndLoss(r), open: await openBalances() }; },
  }),
  tool({ name: "who_owes_us", kind: "READ", any: ["finance.view"], description: "The largest open amounts owed to the company.", input: z.object({ currency: z.enum(CURRENCIES).optional() }), run: async (_c, i) => (await outstanding("IN", { currency: i.currency }, 30)).map((x) => ({ party: x.party, kind: x.party_type, candidate: x.candidate, for: x.description, currency: x.currency, amount: x.amount, received: x.settled, balance: x.balance })) }),
  tool({ name: "my_tasks", kind: "READ", any: ["ai.use"], description: "Open tasks and appointments of the signed-in person.", input: z.object({}), run: async (c) => (await listTasks(c, { status: "OPEN", mine: true })).slice(0, 40).map((x) => ({ id: x.t.id, title: x.t.title, due: x.t.dueAt, priority: x.t.priority, candidate: x.candidate ? fullName(x.candidate) : null })) }),
  tool({ name: "employer_answers", kind: "READ", any: ["sharing.manage", "applications.edit"], description: "Employer decisions that nobody handled yet.", input: z.object({}), run: async (c) => (await reviewQueue(c)).slice(0, 40).map((x) => ({ candidate_id: x.k.id, candidate: fullName(x.k), ref: x.k.ref, employer: x.employer, decision: x.r.decision, comment: x.r.comment, at: x.r.at })) }),

  tool({ name: "create_task", kind: "SAFE", any: ["ai.use"], description: "Adds a task or reminder for the signed-in person.", input: z.object({ title: z.string(), detail: z.string().optional(), due: z.string().optional().describe("ISO date and time"), candidate_id: uid.optional(), priority: z.enum(["LOW", "NORMAL", "HIGH"]).optional() }), run: async (c, i) => { const t = await saveTask(c, { title: i.title, detail: i.detail, dueAt: i.due, candidateId: i.candidate_id, priority: i.priority ?? "NORMAL", kind: "TASK" }); return { id: t.id, saved: true }; } }),
  tool({ name: "add_note", kind: "SAFE", any: ["candidates.edit"], description: "Adds an internal note to a candidate's history.", input: z.object({ candidate_id: uid, text: z.string() }), run: async (c, i) => { await contact(c, { channel: "NOTE", direction: "INTERNAL", body: i.text, candidateId: i.candidate_id }); return { saved: true }; } }),
  tool({
    name: "draft_candidate", kind: "SAFE", any: ["candidates.edit"], description: "Creates a DRAFT candidate that a person must review and accept. Use only facts the user gave. Leave unknown fields out; never guess.",
    input: z.object({ first_name: z.string(), last_name: z.string().optional(), phone: z.string().optional(), email: z.string().optional(), nationality: cc.optional(), city: z.string().optional(), years_experience: z.number().optional(), skills: z.array(z.string()).optional() }),
    run: async (c, i) => { const k = await createCandidate(c, { firstName: i.first_name, lastName: i.last_name, phone: i.phone, email: i.email, nationality: i.nationality, city: i.city, yearsExperience: i.years_experience, skills: i.skills ?? [] }, { draft: "AI" }); return { id: k.id, ref: k.ref, status: "DRAFT", link: `/candidates/${k.id}` }; },
  }),

  tool({ name: "move_stage", kind: "CONFIRM", any: ["applications.edit"], description: "Moves an application to another stage. A reason is needed to go back, hold, reject or cancel.", input: z.object({ application_id: uid, stage: z.string(), reason: z.string().optional() }), summary: async (c, i) => { const { a, name } = await appName(c, i.application_id), st = (await stageList()).find((x) => x.code === i.stage); if (!st) throw new AppError("This stage does not exist"); return `${name} · ${a.ref} (${a.destination}): ${a.stage} → ${st.name}`; }, run: async (c, i) => { const a = await moveStage(c, i.application_id, i.stage, i.reason); return { ref: a.ref, stage: a.stage }; } }),
  tool({ name: "assign_candidate", kind: "CONFIRM", any: ["candidates.view_all"], description: "Gives a candidate to an employee.", input: z.object({ candidate_id: uid, employee_email: z.string() }), summary: async (c, i) => `${await who(c, i.candidate_id)} → ${i.employee_email}`, run: async (c, i) => { const u = one(await db.select().from(s.users).where(sql`lower(${s.users.email}) = ${i.employee_email.toLowerCase()} and ${s.users.status} = 'ACTIVE'`)); await updateCandidate(c, i.candidate_id, { assignedTo: u.id }); return { assigned: u.name }; } }),
  tool({ name: "create_application", kind: "CONFIRM", any: ["applications.edit"], description: "Opens a new application for a candidate and a destination. Prices come from the price list.", input: z.object({ candidate_id: uid, destination: cc, job_id: uid.optional(), employer_id: uid.optional() }), summary: async (c, i) => `${await who(c, i.candidate_id)} → ${i.destination}`, run: async (c, i) => { const a = await createApplication(c, i.candidate_id, { destination: i.destination, jobId: i.job_id, employerId: i.employer_id }); return { id: a.id, ref: a.ref }; } }),
  tool({ name: "share_with_employer", kind: "CONFIRM", any: ["sharing.manage"], description: "Creates a private link so an employer can review candidates. Does not send it.", input: z.object({ title: z.string(), employer_id: uid, candidate_ids: z.array(uid), days: z.number().optional() }), summary: async (c, i) => { const [e] = await db.select().from(s.employers).where(eq(s.employers.id, i.employer_id)); if (!e) throw notFound(); return `${i.title} · ${e.name}: ${(await Promise.all(i.candidate_ids.map((x) => who(c, x)))).join(", ")}`; }, run: async (c, i) => { const r = await createShareLink(c, { title: i.title, employerId: i.employer_id, candidateIds: i.candidate_ids, days: i.days ?? 14 }); return { link_page: `/sharing/${r.link.id}` }; } }),
  tool({
    name: "record_payment", kind: "CONFIRM", any: ["finance.record"], description: "Enters money received from a candidate. It stays 'waiting for confirmation' until accounting confirms it.",
    input: z.object({ candidate_id: uid, amount: z.string(), currency: z.enum(CURRENCIES), method: z.enum(["CASH", "BANK_TRANSFER", "CARD", "OTHER"]), account_name: z.string().describe("Cash box or bank account name"), paid_on: z.string().describe("YYYY-MM-DD"), bank_reference: z.string().optional() }),
    summary: async (c, i) => `${await who(c, i.candidate_id)}: ${i.currency} ${i.amount} · ${i.method} · ${i.account_name} · ${i.paid_on}`,
    run: async (c, i) => { const amount = parseAmount(i.amount, i.currency); if (!amount) throw new AppError("This is not a valid amount"); const a = one(await db.select().from(s.accounts).where(sql`lower(${s.accounts.name}) = ${i.account_name.toLowerCase()}`)); const p = await recordPayment(c, { direction: "IN", partyType: "CANDIDATE", partyId: i.candidate_id, amount, currency: i.currency, method: i.method, accountId: a.id, paidOn: i.paid_on, bankRef: i.bank_reference, idempotencyKey: `ai-${(i as { _key?: string })._key ?? sha256(JSON.stringify(i) + Date.now()).slice(0, 24)}`, note: "Entered through the assistant" }); return { number: p.number, status: p.status }; },
  }),
  tool({ name: "send_email", kind: "CONFIRM", any: ["comms.send"], description: "Sends one e-mail to one candidate. Never for groups.", input: z.object({ candidate_id: uid, subject: z.string(), message: z.string() }), summary: async (c, i) => `${await who(c, i.candidate_id)}\n${i.subject}\n\n${i.message}`, run: async (c, i) => { const m = await contact(c, { channel: "EMAIL", direction: "OUT", subject: i.subject, body: i.message, candidateId: i.candidate_id, send: true }); return { status: m.status, note: m.error }; } }),
];
export const toolsFor = (c: Ctx, allowed?: string[]) => (c.staff && can(c, "ai.use") ? TOOLS.filter((t) => t.any.some((p) => can(c, p)) && (!allowed?.length || allowed.includes(t.name))) : []);
/** strict: every field listed and nothing else allowed, as structured answers need. */
export function jsonSchema(t: z.ZodTypeAny, strict = false): Record<string, unknown> { const { $schema: _s, ...rest } = z.toJSONSchema(t, { io: strict ? "output" : "input" }) as Record<string, unknown>; return rest; }

export type ToolOutcome = { ok: boolean; data?: unknown; error?: string; waiting?: { id: string; summary: string } };
const log = (c: Ctx, source: "ASSISTANT" | "MCP", name: string, input: unknown, ok: boolean, error?: string) => db.insert(s.toolLogs).values({ userId: c.user.id, source, tool: name.slice(0, 80), input, ok, error });
export async function callTool(c: Ctx, source: "ASSISTANT" | "MCP", name: string, raw: unknown, allowed?: string[]): Promise<ToolOutcome> {
  const t = toolsFor(c, allowed).find((x) => x.name === name);
  if (!t) { await log(c, source, name, null, false, "not allowed"); return { ok: false, error: "This tool does not exist or is not allowed for you" }; }
  const p = t.input.safeParse(raw ?? {});
  if (!p.success) { await log(c, source, name, raw, false, "invalid input"); return { ok: false, error: `Invalid input: ${p.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}` }; }
  try {
    if (t.kind === "CONFIRM") {
      const summary = (await t.summary!(c, p.data)).slice(0, 4000);
      const [a] = await db.insert(s.pendingActions).values({ userId: c.user.id, tool: name, input: p.data as Record<string, unknown>, summary, expiresAt: new Date(Date.now() + 24 * 3600e3) }).returning();
      await log(c, source, name, p.data, true, "waiting for confirmation");
      return { ok: true, waiting: { id: a.id, summary }, data: { status: "WAITING_FOR_CONFIRMATION", summary, note: "Nothing was done yet. The person must open the CRM assistant and press Confirm." } };
    }
    const data = await t.run(c, p.data);
    await log(c, source, name, p.data, true);
    return { ok: true, data };
  } catch (e) { const x = toAppError(e); await log(c, source, name, p.data, false, x.code); return { ok: false, error: Object.entries(x.vars ?? {}).reduce((m, [k, v]) => m.replace(`{${k}}`, v), x.code) }; }
}
export const waitingActions = (c: Ctx) => db.select().from(s.pendingActions).where(and(eq(s.pendingActions.userId, c.user.id), eq(s.pendingActions.status, "WAITING"), gt(s.pendingActions.expiresAt, new Date()))).orderBy(s.pendingActions.createdAt);
/** Only the same person, pressing the button in the CRM, can let a prepared action happen. Permissions are checked again now. */
export async function decideAction(c: Ctx, id: string, yes: boolean) {
  const [a] = await db.update(s.pendingActions).set({ status: yes ? "DONE" : "CANCELLED" }).where(and(eq(s.pendingActions.id, id), eq(s.pendingActions.userId, c.user.id), eq(s.pendingActions.status, "WAITING"), gt(s.pendingActions.expiresAt, new Date()))).returning();
  if (!a) throw new AppError("This action was already handled or is too old");
  if (!yes) return null;
  const t = toolsFor(c).find((x) => x.name === a.tool);
  try {
    if (!t) throw forbidden();
    const data = await t.run(c, { ...t.input.parse(a.input) as object, _key: a.id });
    await db.update(s.pendingActions).set({ result: JSON.stringify(data).slice(0, 2000) }).where(eq(s.pendingActions.id, id));
    await audit(db, c, { action: "ASSISTANT_ACTION", entity: "assistant", entityId: id, summary: `${a.tool}: ${a.summary.slice(0, 300)}` });
    return data;
  } catch (e) { const x = toAppError(e); await db.update(s.pendingActions).set({ status: "FAILED", result: x.code }).where(eq(s.pendingActions.id, id)); throw x; }
}

/* ---------- MCP access keys ---------- */
export async function tokenContext(token: string): Promise<{ ctx: Ctx; allowed: string[] } | null> {
  const [r] = token ? await db.select({ t: s.apiTokens, u: s.users }).from(s.apiTokens).innerJoin(s.users, eq(s.users.id, s.apiTokens.userId)).where(and(eq(s.apiTokens.tokenHash, sha256(token)), isNull(s.apiTokens.revokedAt), gt(s.apiTokens.expiresAt, new Date()), eq(s.users.status, "ACTIVE"))) : [];
  if (!r) return null;
  await db.update(s.apiTokens).set({ lastUsedAt: new Date() }).where(eq(s.apiTokens.id, r.t.id));
  const ctx = await contextFor(r.u, "mcp");
  return { ctx: { ...ctx, label: `${r.u.name} (MCP: ${r.t.name})` }, allowed: r.t.tools };
}
