import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, s, type Q, type Tx } from "@/db";
import { add, cmp, fmt, isPos, isZero, min, sub, type Currency } from "@/lib/money";
import { AppError, audit, can, company, forbidden, need, needAny, nextNumber, notFound, notify, one, today, usersWith, type Ctx } from "./core";
import { candidateInScope } from "./scope";

export type Party = (typeof s.obligations.$inferSelect)["partyType"];
export type ObligationRow = typeof s.obligations.$inferSelect & { amount: string; settled: string; pending: string; balance: string; pay_status: PayStatus };
export type PayStatus = "UNPAID" | "PARTIAL" | "PAID" | "OVERPAID" | "FREE" | "CANCELLED";
export async function rows<T>(q: Q, query: SQL): Promise<T[]> { return (await q.execute(query)).rows as T[]; }

/* ================= names ================= */
export async function partyName(q: Q, type: Party, id: string | null, label?: string | null): Promise<string> {
  if (!id) return label || "—";
  const t = { CANDIDATE: null, AGENCY: s.agencies, SUPPLIER: s.recruiters, EMPLOYER: s.employers, STAFF: s.users, VENDOR: null }[type];
  if (type === "CANDIDATE") { const [c] = await q.select().from(s.candidates).where(eq(s.candidates.id, id)); return c ? [c.firstName, c.secondName, c.lastName].filter(Boolean).join(" ") : "—"; }
  if (!t) return label || "—";
  const [r] = await q.select({ n: t.name }).from(t).where(eq(t.id, id));
  return r?.n ?? "—";
}
/** SQL for a party's name, for lists. `a` is the alias of a row with party_type, party_id, party_label. */
export const partyNameSql = (a: string) => sql.raw(`(CASE ${a}.party_type
  WHEN 'CANDIDATE' THEN (SELECT concat_ws(' ', first_name, second_name, last_name) FROM candidates WHERE id = ${a}.party_id)
  WHEN 'AGENCY' THEN (SELECT name FROM agencies WHERE id = ${a}.party_id)
  WHEN 'SUPPLIER' THEN (SELECT name FROM recruiters WHERE id = ${a}.party_id)
  WHEN 'EMPLOYER' THEN (SELECT name FROM employers WHERE id = ${a}.party_id)
  WHEN 'STAFF' THEN (SELECT name FROM users WHERE id = ${a}.party_id)
  ELSE ${a}.party_label END)`);

/* ================= prices ================= */
export type Term = typeof s.priceTerms.$inferSelect;
/** The price in force on a day: this party + this service, then this party, then the default for the service. */
export async function resolvePrice(q: Q, partyType: Party, partyId: string | null, serviceId: string | null, on = today()): Promise<Term | null> {
  const t = s.priceTerms;
  const found = await q.select().from(t).where(and(
    eq(t.partyType, partyType), isNull(t.endedAt), sql`${t.effectiveFrom} <= ${on}`,
    partyId ? sql`(${t.partyId} = ${partyId} or ${t.partyId} is null)` : isNull(t.partyId),
    serviceId ? sql`(${t.serviceId} = ${serviceId} or (${t.serviceId} is null and ${t.partyId} is not null))` : isNull(t.serviceId),
  )).orderBy(sql`(${t.partyId} is not null) desc`, sql`(${t.serviceId} is not null) desc`, desc(t.effectiveFrom), desc(t.createdAt)).limit(1);
  return found[0] ?? null;
}
export type PriceInput = { serviceId?: string | null; partyType: Party; partyId?: string | null; mode: "PAID" | "FREE"; amount?: string | null; currency: Currency; advance?: string | null; accrualStage?: string | null; effectiveFrom?: string | null; note?: string | null; agreementId?: string | null };
export async function setPrice(c: Ctx, i: PriceInput, q?: Tx) {
  need(c, "finance.price");
  if (!["CANDIDATE", "AGENCY", "SUPPLIER", "EMPLOYER"].includes(i.partyType)) throw new AppError("Choose who this price is for");
  if (!i.serviceId && !i.partyId) throw new AppError("Choose the service for this price");
  if (i.mode === "PAID" && !isPos(i.amount)) throw new AppError("Enter a price above zero, or choose Free");
  if (i.mode === "PAID" && i.advance && cmp(i.advance, i.amount!) > 0) throw new AppError("The advance cannot be larger than the price");
  const run = async (tx: Tx) => {
    const [t] = await tx.insert(s.priceTerms).values({ serviceId: i.serviceId || null, partyType: i.partyType, partyId: i.partyId || null, agreementId: i.agreementId || null, mode: i.mode, amount: i.mode === "FREE" ? "0" : i.amount!, currency: i.currency, advance: i.mode === "FREE" ? "0" : i.advance || "0", accrualStage: i.accrualStage || null, effectiveFrom: i.effectiveFrom || today(), note: i.note || null, createdBy: c.user.id }).returning();
    await audit(tx, c, { action: "PRICE_SET", entity: "price", entityId: t.id, summary: `${i.partyType} ${i.mode === "FREE" ? "FREE" : fmt(t.amount, t.currency)}`, after: t });
    return t;
  };
  return q ? run(q) : db.transaction(run);
}
export async function endPrice(c: Ctx, id: string) {
  need(c, "finance.price");
  await db.transaction(async (tx) => { await tx.update(s.priceTerms).set({ endedAt: new Date() }).where(eq(s.priceTerms.id, id)); await audit(tx, c, { action: "PRICE_ENDED", entity: "price", entityId: id }); });
}

/* ================= what is owed ================= */
type App = typeof s.applications.$inferSelect;
type NewObligation = { direction: "IN" | "OUT"; category: ObligationRow["category"]; partyType: Party; partyId: string | null; partyLabel?: string | null; candidateId?: string | null; applicationId?: string | null; description: string; mode?: "PAID" | "FREE"; amount: string; currency: Currency; advanceDue?: string; accrualStage?: string | null; recognisedOn?: string | null; dueOn?: string | null; termId?: string | null; overrideReason?: string | null };
async function insertObligation(tx: Tx, c: Ctx, o: NewObligation) {
  const { amount, ...rest } = o;
  const [r] = await tx.insert(s.obligations).values({ ...rest, mode: o.mode ?? "PAID", agreedAmount: amount, ref: await nextNumber(tx, "CHG"), createdBy: c.user.id }).returning();
  await audit(tx, c, { action: "AMOUNT_AGREED", entity: "obligation", entityId: r.id, summary: `${r.ref} ${r.partyType} ${r.mode === "FREE" ? "FREE" : fmt(r.agreedAmount, r.currency)}`, after: r });
  return r;
}
export type Override = { amount: string; currency: Currency; reason: string; /** Agreed advance, part of the amount. */ advance?: string | null };
export type MoneyPlan = { candidate?: Override; agency?: Override; supplier?: Override; split?: { candidate: string; agency: string } };

/** Who pays or is paid for one application. The same income is never charged to two parties. */
export function chargesFor(a: Pick<App, "payer" | "candidateId" | "agencyId" | "recruiterId" | "employerId">) {
  const list: { key: "candidate" | "agency" | "supplier" | "employer"; partyType: Party; partyId: string; direction: "IN" | "OUT"; category: ObligationRow["category"] }[] = [];
  if (a.payer !== "AGENCY") list.push({ key: "candidate", partyType: "CANDIDATE", partyId: a.candidateId, direction: "IN", category: "SERVICE" });
  if (a.payer !== "CANDIDATE" && a.agencyId) list.push({ key: "agency", partyType: "AGENCY", partyId: a.agencyId, direction: "IN", category: "SERVICE" });
  if (a.recruiterId) list.push({ key: "supplier", partyType: "SUPPLIER", partyId: a.recruiterId, direction: "OUT", category: "RECRUITMENT_COST" });
  if (a.employerId) list.push({ key: "employer", partyType: "EMPLOYER", partyId: a.employerId, direction: "IN", category: "EMPLOYER_FEE" });
  return list;
}
/**
 * Creates the missing amounts of an application from the price list. Safe to call again: what exists is kept.
 * A party without a price gets nothing (the screens say "Price not set"); it is never treated as zero.
 */
export async function chargeApplication(tx: Tx, c: Ctx, a: App, plan: MoneyPlan = {}) {
  if ((plan.candidate || plan.agency || plan.supplier || plan.split) && !can(c, "finance.price")) throw new AppError("Only the manager can change a price", 403);
  if (a.payer === "SPLIT" && !a.agencyId) throw new AppError("Choose the agency that pays a part");
  if (a.payer === "AGENCY" && !a.agencyId) throw new AppError("Choose the agency that pays");
  const [svc] = a.serviceId ? await tx.select().from(s.services).where(eq(s.services.id, a.serviceId)) : [];
  const have = await tx.select().from(s.obligations).where(and(eq(s.obligations.applicationId, a.id), eq(s.obligations.status, "ACTIVE")));
  const stageSort = await stageOrder(tx);
  for (const ch of chargesFor(a)) {
    if (have.some((h) => h.partyType === ch.partyType && h.partyId === ch.partyId && h.category === ch.category)) continue;
    let term = await resolvePrice(tx, ch.partyType, ch.partyId, a.serviceId);
    let amount = term?.amount, currency = term?.currency, mode = term?.mode ?? "PAID", reason: string | null = null;
    const o = ch.key === "employer" ? undefined : plan[ch.key];
    if (o) {
      if (!o.reason.trim()) throw new AppError("Please write why the price is different");
      if (!isPos(o.amount)) throw new AppError("Enter a price above zero");
      amount = o.amount; currency = o.currency; mode = "PAID"; reason = o.reason.trim();
      if (o.advance && cmp(o.advance, o.amount) > 0) throw new AppError("The advance cannot be more than the total");
    }
    if (a.payer === "SPLIT" && ch.category === "SERVICE") {
      const base = plan.candidate ?? (await resolvePrice(tx, "CANDIDATE", a.candidateId, a.serviceId));
      if (!plan.split || !base) throw new AppError("The manager must divide the price between the candidate and the agency");
      if (add(plan.split.candidate, plan.split.agency) !== add(base.amount)) throw new AppError("The two parts must add up to the agreed price");
      amount = plan.split[ch.key as "candidate" | "agency"]; currency = base.currency; mode = "PAID"; reason = "Divided between candidate and agency"; term = null;
      if (!isPos(amount)) throw new AppError("Each part must be above zero");
    }
    if (!amount || !currency) continue;
    const accrual = term?.accrualStage ?? null;
    const dueNow = !accrual || (stageSort.get(a.stage)?.kind === "MAIN" && stageSort.get(a.stage)!.sort >= (stageSort.get(accrual)?.sort ?? 0));
    await insertObligation(tx, c, {
      direction: ch.direction, category: ch.category, partyType: ch.partyType, partyId: ch.partyId, candidateId: a.candidateId, applicationId: a.id,
      description: svc?.name ?? (ch.key === "employer" ? "Employer recruitment fee" : ch.key === "supplier" ? "Recruitment cost" : "Recruitment service"),
      mode, amount, currency: currency as Currency, advanceDue: o ? (o.advance && isPos(o.advance) ? o.advance : "0") : term && cmp(term.advance, amount) <= 0 ? term.advance : "0", accrualStage: accrual, recognisedOn: dueNow ? today() : null, termId: term?.id ?? null, overrideReason: reason,
    });
  }
  await useAdvances(tx, c, a.candidateId);
}
/**
 * A candidate's own advance, and an advance that a company gave for this candidate, pay the candidate's new amounts by themselves.
 * A general advance of a company is never used without a person deciding for whom.
 */
async function useAdvances(tx: Tx, c: Ctx, candidateId: string) {
  const pairs = await rows<{ p: string; o: string }>(tx, sql`
    select p.id as p, v.id as o from v_payments p join v_obligations v on v.candidate_id = ${candidateId} and v.status = 'ACTIVE' and v.currency = p.currency and v.direction = p.direction and v.balance - v.pending > 0 and v.created_at >= p.created_at
      and ((v.party_type = p.party_type and v.party_id = p.party_id and (p.party_type = 'CANDIDATE' or p.for_candidate_id = v.candidate_id)) or (v.party_type = 'CANDIDATE' and v.party_id = p.for_candidate_id))
    where p.status = 'CONFIRMED' and p.kind = 'PAYMENT' and p.unallocated > 0 order by p.paid_on, p.created_at, (v.party_type = p.party_type) desc, v.created_at`);
  for (const x of pairs) {
    const [p] = await rows<{ number: string; unallocated: string }>(tx, sql`select number, unallocated from v_payments where id = ${x.p}`), o = await obligation(tx, x.o), part = min(p.unallocated, sub(o.balance, o.pending));
    if (!isPos(part)) continue;
    const [done] = await tx.insert(s.allocations).values({ paymentId: x.p, obligationId: x.o, amount: part, createdBy: c.user.id }).onConflictDoNothing().returning();
    if (done) await audit(tx, c, { action: "ADVANCE_USED", entity: "payment", entityId: x.p, summary: `${p.number} → ${o.ref} ${fmt(part, o.currency)}` });
  }
}
async function stageOrder(q: Q) { return new Map((await q.select().from(s.stages)).map((x) => [x.code, x])); }
/** Called when an application moves forward: amounts tied to that stage become due. */
export async function recogniseForStage(tx: Tx, applicationId: string, stage: string) {
  const order = await stageOrder(tx), now = order.get(stage);
  if (!now || now.kind !== "MAIN") return;
  const waiting = await tx.select().from(s.obligations).where(and(eq(s.obligations.applicationId, applicationId), eq(s.obligations.status, "ACTIVE"), isNull(s.obligations.recognisedOn)));
  for (const o of waiting) if ((order.get(o.accrualStage ?? "")?.sort ?? 0) <= now.sort) await tx.update(s.obligations).set({ recognisedOn: today() }).where(eq(s.obligations.id, o.id));
}
export async function obligation(q: Q, id: string): Promise<ObligationRow> { return one((await getObligations(q, sql`v.id = ${id}`))); }
export async function getObligations(q: Q, where: SQL, order: SQL = sql`v.created_at`): Promise<ObligationRow[]> {
  const r = await rows<Record<string, unknown>>(q, sql`select v.* from v_obligations v where ${where} order by ${order}`);
  return r.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k === "pay_status" ? k : k.replace(/_([a-z])/g, (_, l) => l.toUpperCase()), v])) as unknown as ObligationRow);
}
/** May this person see this obligation at all? */
async function seeObligation(c: Ctx, o: ObligationRow) {
  if (o.direction === "OUT") { needAny(c, "finance.costs", "expenses.approve", "payroll.manage"); return; }
  if (can(c, "finance.view")) return;
  if (!o.candidateId) throw notFound();
  await candidateInScope(c, o.candidateId);
}

export async function adjustObligation(c: Ctx, id: string, newAmount: string, reason: string) {
  need(c, "finance.adjust");
  if (!reason.trim()) throw new AppError("Please write the reason");
  return db.transaction(async (tx) => {
    await tx.select().from(s.obligations).where(eq(s.obligations.id, id)).for("update");
    const o = await obligation(tx, id);
    if (o.category === "SERVICE" || o.category === "RECRUITMENT_COST" || o.category === "EMPLOYER_FEE") need(c, "finance.price");
    const delta = sub(newAmount, o.amount);
    if (isZero(delta)) throw new AppError("This is already the amount");
    await assertNotInvoiced(tx, id);
    await tx.insert(s.obligationAdjustments).values({ obligationId: id, delta, reason: reason.trim(), effectiveOn: today(), createdBy: c.user.id });
    await audit(tx, c, { action: "AMOUNT_CORRECTED", entity: "obligation", entityId: id, summary: `${o.ref}: ${fmt(o.amount, o.currency)} → ${fmt(newAmount, o.currency)}`, after: { reason } });
    await fitPlan(tx, c, id);
  });
}
/** What invoices already ask for on this amount: live invoices minus issued credit notes. Advance invoices are only a request for a part and do not count. */
async function invoicedNet(q: Q, obligationId: string) {
  const [x] = await rows<{ n: string | null }>(q, sql`select coalesce(sum(case when i.type = 'CREDIT_NOTE' then -l.amount else l.amount end), 0) as n from invoice_lines l join invoices i on i.id = l.invoice_id
    where l.obligation_id = ${obligationId} and ((i.type = 'INVOICE' and i.status in ('DRAFT','ISSUED')) or (i.type = 'CREDIT_NOTE' and i.status = 'ISSUED'))`);
  return x?.n ?? "0";
}
const PRICED = ["SERVICE", "RECRUITMENT_COST", "EMPLOYER_FEE"];
export type AdditionInput = { obligationId: string; amount: string; reason: string; on?: string | null; idempotencyKey: string };
/** A new amount agreed later, on top of the original price. The original price stays as it was; the addition keeps its own date, reason and author. It is not money received. */
export async function addAdditionalAmount(c: Ctx, i: AdditionInput, outer?: Tx) {
  need(c, "finance.adjust");
  if (!isPos(i.amount)) throw new AppError("Enter an amount above zero");
  if (!i.reason?.trim()) throw new AppError("Please write the reason");
  const on = i.on || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)) || on > today()) throw new AppError("The date cannot be in the future");
  if (!i.idempotencyKey || i.idempotencyKey.length < 8) throw new AppError("Please reload the page and try again");
  const run = async (tx: Tx) => {
    await tx.select().from(s.obligations).where(eq(s.obligations.id, i.obligationId)).for("update");
    // A second click waits for the first and then finds it: one click, one record.
    const [dup] = await tx.select().from(s.obligationAdjustments).where(eq(s.obligationAdjustments.idempotencyKey, i.idempotencyKey));
    if (dup) return dup;
    const o = await obligation(tx, i.obligationId);
    if (PRICED.includes(o.category)) need(c, "finance.price");
    if (o.candidateId && !outer) await candidateInScope(c, o.candidateId); // a new candidate saved in the same step is checked by its caller
    if (o.direction !== "IN" || o.status !== "ACTIVE" || o.mode !== "PAID") throw new AppError("An additional amount is added to an open amount owed to us");
    const [a] = await tx.insert(s.obligationAdjustments).values({ obligationId: o.id, delta: i.amount, reason: i.reason.trim(), effectiveOn: on, kind: "ADDITIONAL", idempotencyKey: i.idempotencyKey, createdBy: c.user.id }).returning();
    await audit(tx, c, { action: "AMOUNT_ADDED", entity: "obligation", entityId: o.id, summary: `${o.ref}: ${fmt(o.amount, o.currency)} + ${fmt(i.amount, o.currency)} = ${fmt(add(o.amount, i.amount), o.currency)}`, after: { adjustment: a.id, reason: a.reason, on } });
    await fitPlan(tx, c, o.id);
    return a;
  };
  return outer ? run(outer) : db.transaction(run);
}
/** Takes back an additional amount with a new dated row. The first row stays, so the history shows both. */
export async function reverseAdditionalAmount(c: Ctx, adjustmentId: string, reason: string) {
  need(c, "finance.adjust");
  if (!reason?.trim()) throw new AppError("Please write the reason");
  return db.transaction(async (tx) => {
    const first = one(await tx.select().from(s.obligationAdjustments).where(and(eq(s.obligationAdjustments.id, adjustmentId), eq(s.obligationAdjustments.kind, "ADDITIONAL"), isNull(s.obligationAdjustments.reverses))));
    if (!isPos(first.delta)) throw notFound();
    await tx.select().from(s.obligations).where(eq(s.obligations.id, first.obligationId)).for("update");
    const [done] = await tx.select({ id: s.obligationAdjustments.id }).from(s.obligationAdjustments).where(eq(s.obligationAdjustments.reverses, first.id));
    if (done) throw new AppError("This additional amount was already taken back");
    const o = await obligation(tx, first.obligationId);
    if (PRICED.includes(o.category)) need(c, "finance.price");
    if (o.candidateId) await candidateInScope(c, o.candidateId);
    if (cmp(await invoicedNet(tx, o.id), sub(o.amount, first.delta)) > 0) throw new AppError("An invoice uses this amount. Cancel it or issue a credit note first");
    const [a] = await tx.insert(s.obligationAdjustments).values({ obligationId: o.id, delta: sub("0", first.delta), reason: reason.trim(), effectiveOn: today(), kind: "ADDITIONAL", reverses: first.id, createdBy: c.user.id }).returning();
    await audit(tx, c, { action: "AMOUNT_ADDED_REVERSED", entity: "obligation", entityId: o.id, summary: `${o.ref}: - ${fmt(first.delta, o.currency)} (${first.reason})`, after: { adjustment: a.id, reverses: first.id, reason: a.reason } });
    await fitPlan(tx, c, o.id);
    return a;
  });
}
/** Every change to the agreed amounts of a candidate, oldest first. */
export type AmountChange = { id: string; obligation_id: string; ref: string; currency: string; kind: "CORRECTION" | "ADDITIONAL"; delta: string; reason: string; effective_on: string; created_at: string; by: string | null; reverses: string | null; reversed: boolean };
export const amountChanges = (q: Q, obligationIds: string[]) => (obligationIds.length ? rows<AmountChange>(q, sql`
  select j.id, j.obligation_id, o.ref, o.currency, j.kind, j.delta, j.reason, j.effective_on, j.created_at, (select name from users where id = j.created_by) as by, j.reverses,
    exists (select 1 from obligation_adjustments r where r.reverses = j.id) as reversed
  from obligation_adjustments j join obligations o on o.id = j.obligation_id
  where j.obligation_id in (${sql.join(obligationIds.map((x) => sql`${x}::uuid`), sql`, `)}) order by j.effective_on, j.created_at`) : Promise.resolve([] as AmountChange[]));
/* ---------- installments ---------- */
export type Installment = { id: string; obligation_id: string; no: number; count: number; due_on: string; amount: string; paid: string; remaining: string; currency: string };
export const plansOf = (q: Q, obligationIds: string[]) => (obligationIds.length ? rows<Installment>(q, sql`select id, obligation_id, no, count, due_on, amount, paid, remaining, currency from v_installments where obligation_id in (${sql.join(obligationIds.map((x) => sql`${x}::uuid`), sql`, `)}) order by obligation_id, no`) : Promise.resolve([]));
async function writePlan(tx: Tx, c: Ctx, obligationId: string, items: { dueOn: string; amount: string }[]) {
  await tx.update(s.installments).set({ replacedAt: new Date() }).where(and(eq(s.installments.obligationId, obligationId), isNull(s.installments.replacedAt)));
  if (items.length) await tx.insert(s.installments).values(items.map((x, i) => ({ obligationId, no: i + 1, dueOn: x.dueOn, amount: x.amount, createdBy: c.user.id })));
}
/** Divides one agreed amount into dated parts. The price itself never changes here. An empty list removes the plan. */
export async function savePlan(c: Ctx, obligationId: string, items: { dueOn: string; amount: string }[]) {
  need(c, "finance.adjust");
  return db.transaction(async (tx) => {
    await tx.select().from(s.obligations).where(eq(s.obligations.id, obligationId)).for("update");
    const o = await obligation(tx, obligationId);
    if (o.direction === "OUT") need(c, "finance.costs");
    if (o.status !== "ACTIVE" || !isPos(o.amount)) throw new AppError("Only an open amount can be divided");
    if (items.length > 60) throw new AppError("A plan has at most 60 installments");
    if (items.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x.dueOn) || Number.isNaN(Date.parse(x.dueOn)))) throw new AppError("Every installment needs a date");
    if (items.some((x) => !isPos(x.amount))) throw new AppError("Every installment must be above zero");
    const total = add(...items.map((x) => x.amount));
    if (items.length && cmp(total, o.amount) !== 0) throw new AppError("The installments add up to {sum}, but the amount is {total}", 400, { sum: fmt(total, o.currency), total: fmt(o.amount, o.currency) });
    const list = [...items].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    await writePlan(tx, c, obligationId, list);
    await audit(tx, c, { action: list.length ? "INSTALLMENTS_SET" : "INSTALLMENTS_REMOVED", entity: "obligation", entityId: obligationId, summary: `${o.ref} ${list.length ? `${list.length} × ${fmt(o.amount, o.currency)}` : ""}`.trim(), after: { list } });
  });
}
/** After a correction or a credit note the plan follows the new total: the last parts grow or shrink. */
async function fitPlan(tx: Tx, c: Ctx, obligationId: string) {
  const live = await plansOf(tx, [obligationId]);
  if (!live.length) return;
  const o = await obligation(tx, obligationId), list = live.map((x) => ({ dueOn: x.due_on, amount: x.amount }));
  let diff = sub(o.amount, add(...list.map((x) => x.amount)));
  if (isZero(diff)) return;
  if (isPos(diff)) list[list.length - 1].amount = add(list[list.length - 1].amount, diff);
  else for (diff = sub("0", diff); isPos(diff) && list.length; ) { const last = list[list.length - 1], cut = min(last.amount, diff); last.amount = sub(last.amount, cut); diff = sub(diff, cut); if (isZero(last.amount)) list.pop(); }
  await writePlan(tx, c, obligationId, list);
  await audit(tx, c, { action: "INSTALLMENTS_FITTED", entity: "obligation", entityId: obligationId, summary: `${o.ref} ${fmt(o.amount, o.currency)}`, after: { list } });
}
async function assertNotInvoiced(q: Q, obligationId: string) {
  const live = await q.select({ n: s.invoices.number }).from(s.invoiceLines).innerJoin(s.invoices, eq(s.invoices.id, s.invoiceLines.invoiceId)).where(and(eq(s.invoiceLines.obligationId, obligationId), inArray(s.invoices.status, ["DRAFT", "ISSUED"]), eq(s.invoices.type, "INVOICE")));
  if (live.length) throw new AppError("An invoice uses this amount. Cancel it or issue a credit note first");
}
/** Sets the amount to zero with a dated reason; money already received stays visible as a credit. */
export async function cancelObligation(c: Ctx, id: string, reason: string, outer?: Tx) {
  if (!outer) need(c, "finance.adjust");
  if (!reason.trim()) throw new AppError("Please write the reason");
  const run = async (tx: Tx) => {
    await tx.select().from(s.obligations).where(eq(s.obligations.id, id)).for("update");
    const o = await obligation(tx, id);
    if (o.status === "CANCELLED") return;
    await assertNotInvoiced(tx, id);
    if (!isZero(o.amount)) await tx.insert(s.obligationAdjustments).values({ obligationId: id, delta: sub("0", o.amount), reason: `Cancelled: ${reason.trim()}`, effectiveOn: today(), createdBy: c.user.id });
    await fitPlan(tx, c, id);
    await tx.update(s.obligations).set({ status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason.trim() }).where(eq(s.obligations.id, id));
    await audit(tx, c, { action: "AMOUNT_CANCELLED", entity: "obligation", entityId: id, summary: `${o.ref} ${fmt(o.amount, o.currency)}`, after: { reason } });
  };
  return outer ? run(outer) : db.transaction(run);
}

/* ================= money that moves ================= */
export type PaymentInput = {
  direction: "IN" | "OUT"; partyType: Party; partyId?: string | null; partyLabel?: string | null; amount: string; currency: Currency; method: "CASH" | "BANK_TRANSFER" | "CARD" | "OTHER";
  accountId: string; paidOn: string; bankRef?: string | null; note?: string | null; collectedBy?: string | null; idempotencyKey: string;
  /** Pay these first; the rest goes to the oldest open amounts of the same party and currency. */
  obligationIds?: string[]; applicationId?: string | null; confirmNow?: boolean; /** Keep the rest as an advance instead of paying older amounts. */ onlyListed?: boolean;
  /** A company gives this money for one candidate: it pays only amounts of that candidate, and the rest waits for that candidate. */ forCandidateId?: string | null;
  /** The agreed advance. Only a label: it is counted once, like any payment. */ isAdvance?: boolean;
  /** What the person paid it as. Only a label: every payment counts once in "paid". */ payType?: PayType | null;
};
export const PAY_TYPES = ["ADVANCE", "INSTALLMENT", "ADDITIONAL"] as const;
export type PayType = (typeof PAY_TYPES)[number];
export type Payment = typeof s.payments.$inferSelect;

const COMPANY: Party[] = ["AGENCY", "EMPLOYER", "SUPPLIER"];
async function assertMayRecord(c: Ctx, i: { direction: "IN" | "OUT"; partyType: Party; partyId?: string | null; forCandidateId?: string | null }) {
  need(c, "finance.record");
  if (can(c, "finance.view")) return;
  // Ordinary staff may only record money received, for files they are allowed to see.
  if (i.direction !== "IN" || !i.partyId) throw forbidden();
  if (i.partyType === "CANDIDATE") { await candidateInScope(c, i.partyId); return; }
  if (i.forCandidateId && COMPANY.includes(i.partyType)) { await candidateInScope(c, i.forCandidateId); return; }
  if (i.partyType === "AGENCY") {
    const mine = await db.select({ id: s.applications.id }).from(s.applications).where(and(eq(s.applications.agencyId, i.partyId), eq(s.applications.assignedTo, c.user.id))).limit(1);
    if (mine.length) return;
  }
  throw forbidden();
}
export async function recordPayment(c: Ctx, i: PaymentInput, outer?: Tx): Promise<Payment> {
  if (!outer) await assertMayRecord(c, i);
  if (!isPos(i.amount)) throw new AppError("Enter an amount above zero");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.paidOn) || i.paidOn > today()) throw new AppError("The payment date cannot be in the future");
  if (!i.idempotencyKey || i.idempotencyKey.length < 8) throw new AppError("Please reload the page and try again");
  if (i.method === "BANK_TRANSFER" && !i.bankRef?.trim()) throw new AppError("Enter the bank or slip reference");
  if (i.partyType !== "VENDOR" && !i.partyId) throw new AppError("Choose the name");
  const kid = i.forCandidateId || null;
  if (kid && !COMPANY.includes(i.partyType)) throw new AppError("Only a company can pay for a candidate");
  if (kid) await candidateInScope(c, kid);
  const run = async (tx: Tx) => {
    const acc = one(await tx.select().from(s.accounts).where(and(eq(s.accounts.id, i.accountId), eq(s.accounts.active, true))));
    if (acc.currency !== i.currency) throw new AppError("This cash box or bank account uses another currency");
    const [p] = await tx.insert(s.payments).values({
      number: await nextNumber(tx, "TRX"), direction: i.direction, partyType: i.partyType, partyId: i.partyId || null, partyLabel: i.partyLabel || null, amount: i.amount, currency: i.currency, method: i.method,
      accountId: i.accountId, paidOn: i.paidOn, bankRef: i.bankRef?.trim() || null, note: i.note?.trim() || null, collectedBy: i.collectedBy || c.user.id, enteredBy: c.user.id, idempotencyKey: i.idempotencyKey, forCandidateId: kid, isAdvance: (!!i.isAdvance || i.payType === "ADVANCE") && i.direction === "IN", payType: i.direction === "IN" ? (i.payType ?? (i.isAdvance ? "ADVANCE" : null)) : null,
    }).onConflictDoNothing({ target: s.payments.idempotencyKey }).returning();
    if (!p) {
      const old = one(await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, i.idempotencyKey)));
      if (old.amount !== add(i.amount) || old.partyId !== (i.partyId || null) || old.currency !== i.currency || old.enteredBy !== c.user.id) throw new AppError("Please reload the page and try again");
      return old; // pressed twice: the first one counts
    }
    let left = p.amount;
    const party = i.partyId ? sql`v.party_type = ${i.partyType} and v.party_id = ${i.partyId}` : sql`false`;
    const listed = i.obligationIds?.length ? sql`v.id in (${sql.join(i.obligationIds.map((x) => sql`${x}::uuid`), sql`, `)})` : i.applicationId ? sql`v.application_id = ${i.applicationId}` : sql`false`;
    // For one candidate: first what this company owes for that person, then what the person owes.
    const same = sql`(v.party_type = ${i.partyType} and v.party_id = ${i.partyId ?? null})`, open = kid ? await getObligations(tx, sql`v.direction = ${i.direction} and v.currency = ${i.currency} and v.status = 'ACTIVE' and v.balance - v.pending > 0 and v.candidate_id = ${kid} and (${same} or (v.direction = 'IN' and v.party_type = 'CANDIDATE' and v.party_id = ${kid}))`, sql`case when ${same} then 0 else 1 end, v.created_at`)
      : await getObligations(tx, sql`v.direction = ${i.direction} and v.currency = ${i.currency} and v.status = 'ACTIVE' and v.balance - v.pending > 0 and (${i.onlyListed ? sql`false` : party} or ${listed}) and v.party_type = ${i.partyType}`, sql`case when ${listed} then 0 else 1 end, v.created_at`);
    for (const o of open) {
      if (!isPos(left)) break;
      const part = min(left, sub(o.balance, o.pending));
      await tx.insert(s.allocations).values({ paymentId: p.id, obligationId: o.id, amount: part, createdBy: c.user.id });
      left = sub(left, part);
    }
    await audit(tx, c, { action: "PAYMENT_RECORDED", entity: "payment", entityId: p.id, summary: `${p.number} ${p.direction} ${fmt(p.amount, p.currency)}`, after: p });
    if (i.confirmNow && can(c, "finance.confirm")) return confirmInside(tx, c, p.id);
    await notify(tx, await usersWith(tx, "finance.confirm"), "Payment {number} of {amount} waits for confirmation", "/finance/payments?status=PENDING", { number: p.number, amount: fmt(p.amount, p.currency) });
    return p;
  };
  return outer ? run(outer) : db.transaction(run);
}
async function confirmInside(tx: Tx, c: Ctx, id: string) {
  const p = one(await tx.select().from(s.payments).where(eq(s.payments.id, id)).for("update"));
  if (p.status !== "PENDING") throw new AppError("This payment was already handled");
  const receiptNo = await nextNumber(tx, p.kind === "REFUND" ? "RFD" : p.direction === "IN" ? RECEIPT_PREFIX[p.partyType] ?? "RCP" : "PV");
  const [u] = await tx.update(s.payments).set({ status: "CONFIRMED", confirmedBy: c.user.id, confirmedAt: new Date(), receiptNo }).where(eq(s.payments.id, id)).returning();
  await audit(tx, c, { action: "PAYMENT_CONFIRMED", entity: "payment", entityId: id, summary: `${u.number} → ${receiptNo} ${fmt(u.amount, u.currency)}` });
  const kid = u.forCandidateId ?? (u.partyType === "CANDIDATE" ? u.partyId : null);
  if (kid && u.kind === "PAYMENT") await useAdvances(tx, c, kid); // an application may have been opened while this payment waited
  if (u.enteredBy !== c.user.id) await notify(tx, [u.enteredBy], "Payment {number} was confirmed", `/finance/payments/${id}`, { number: u.number });
  return u;
}
/** Every party has its own receipt and invoice numbers: candidate, agency, employer and recruitment company documents never share a sequence. */
export const RECEIPT_PREFIX: Partial<Record<Party, string>> = { CANDIDATE: "RCC", AGENCY: "RCA", EMPLOYER: "RCE", SUPPLIER: "RCS" };
export const INVOICE_PREFIX: Partial<Record<Party, string>> = { CANDIDATE: "INC", AGENCY: "INA", EMPLOYER: "INE" };
export async function confirmPayment(c: Ctx, id: string) { need(c, "finance.confirm"); return db.transaction((tx) => confirmInside(tx, c, id)); }
export async function closePayment(c: Ctx, id: string, to: "REJECTED" | "REVERSED", reason: string) {
  need(c, "finance.confirm");
  if (!reason.trim()) throw new AppError("Please write the reason");
  await db.transaction(async (tx) => {
    const [p] = await tx.update(s.payments).set({ status: to, closedBy: c.user.id, closedAt: new Date(), closeReason: reason.trim() }).where(and(eq(s.payments.id, id), eq(s.payments.status, to === "REJECTED" ? "PENDING" : "CONFIRMED"))).returning();
    if (!p) throw new AppError("This payment was already handled");
    await audit(tx, c, { action: `PAYMENT_${to}`, entity: "payment", entityId: id, summary: `${p.number} ${fmt(p.amount, p.currency)}`, after: { reason } });
    await notify(tx, [p.enteredBy === c.user.id ? null : p.enteredBy], to === "REJECTED" ? "Payment {number} was rejected" : "Payment {number} was reversed", `/finance/payments/${id}`, { number: p.number });
  });
}
export type Correction = { amount: string; paidOn: string; method: PaymentInput["method"]; accountId: string; bankRef?: string | null; note?: string | null; payType?: PayType | null; reason: string; idempotencyKey: string };
/** A wrong amount, date, method or reference: the payment is reversed (or rejected while it waits) and the right one is entered
 * in the same step, against the same amounts owed. Nothing is deleted; both payments and the reason stay in the history. */
export async function correctPayment(c: Ctx, id: string, i: Correction) {
  need(c, "finance.confirm");
  if (!i.reason?.trim()) throw new AppError("Please write the reason");
  return db.transaction(async (tx) => {
    const p = one(await tx.select().from(s.payments).where(eq(s.payments.id, id)).for("update"));
    const [done] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, i.idempotencyKey));
    if (done) return done; // the same form sent twice
    if (p.kind !== "PAYMENT" || !["PENDING", "CONFIRMED"].includes(p.status)) throw new AppError("This payment was already handled");
    const to = p.status === "CONFIRMED" ? "REVERSED" : "REJECTED";
    const obligationIds = (await tx.select({ id: s.allocations.obligationId }).from(s.allocations).where(eq(s.allocations.paymentId, id))).map((x) => x.id);
    await tx.update(s.payments).set({ status: to, closedBy: c.user.id, closedAt: new Date(), closeReason: `Corrected: ${i.reason.trim()}` }).where(eq(s.payments.id, id));
    const n = await recordPayment(c, { direction: p.direction, partyType: p.partyType as Party, partyId: p.partyId, partyLabel: p.partyLabel, forCandidateId: p.forCandidateId, amount: i.amount, currency: p.currency as Currency, method: i.method, accountId: i.accountId, paidOn: i.paidOn, bankRef: i.bankRef, note: i.note ?? p.note, payType: i.payType ?? (p.payType as PayType | null), isAdvance: p.isAdvance && !i.payType, collectedBy: p.collectedBy, idempotencyKey: i.idempotencyKey, obligationIds, onlyListed: obligationIds.length > 0, confirmNow: p.status === "CONFIRMED" }, tx);
    await tx.update(s.payments).set({ replaces: p.id }).where(eq(s.payments.id, n.id));
    await audit(tx, c, { action: "PAYMENT_CORRECTED", entity: "payment", entityId: id, summary: `${p.number} ${fmt(p.amount, p.currency)} → ${n.number} ${fmt(n.amount, n.currency)}`, before: p, after: { replacement: n.id, reason: i.reason.trim() } });
    return n;
  });
}
/** Real money going back. It can never be more than what was really received. */
export async function refund(c: Ctx, i: { obligationId: string; amount: string; method: PaymentInput["method"]; accountId: string; paidOn: string; bankRef?: string; reason: string; idempotencyKey: string; /** Who gets it back, as TYPE:id, when a company paid for the candidate. */ payer?: string | null }) {
  need(c, "finance.confirm");
  if (!i.reason.trim()) throw new AppError("Please write the reason");
  if (!isPos(i.amount)) throw new AppError("Enter an amount above zero");
  if (i.paidOn > today()) throw new AppError("The payment date cannot be in the future");
  return db.transaction(async (tx) => {
    const [dup] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, i.idempotencyKey));
    if (dup) return dup;
    await tx.select().from(s.obligations).where(eq(s.obligations.id, i.obligationId)).for("update");
    const o = await obligation(tx, i.obligationId);
    const payers = await paidBy(tx, [o.id]), own = (x: Payer) => x.party_type === o.partyType && x.party_id === o.partyId, to = i.payer ? payers.find((x) => `${x.party_type}:${x.party_id}` === i.payer) : (payers.find(own) ?? payers[0]), max = to?.net ?? "0";
    if (!to || cmp(i.amount, max) > 0) throw new AppError("The refund is larger than the money received ({max})", 400, { max: fmt(max, o.currency) });
    const acc = one(await tx.select().from(s.accounts).where(eq(s.accounts.id, i.accountId)));
    if (acc.currency !== o.currency) throw new AppError("This cash box or bank account uses another currency");
    const [p] = await tx.insert(s.payments).values({ number: await nextNumber(tx, "TRX"), kind: "REFUND", direction: o.direction === "IN" ? "OUT" : "IN", partyType: to.party_type, partyId: to.party_id, partyLabel: o.partyLabel, forCandidateId: own(to) ? null : o.candidateId, amount: i.amount, currency: o.currency, method: i.method, accountId: i.accountId, paidOn: i.paidOn, bankRef: i.bankRef || null, note: i.reason.trim(), collectedBy: c.user.id, enteredBy: c.user.id, idempotencyKey: i.idempotencyKey }).returning();
    await tx.insert(s.allocations).values({ paymentId: p.id, obligationId: o.id, amount: i.amount, createdBy: c.user.id });
    await audit(tx, c, { action: "REFUND_RECORDED", entity: "payment", entityId: p.id, summary: `${p.number} ${fmt(p.amount, p.currency)}`, after: { reason: i.reason } });
    return confirmInside(tx, c, p.id);
  });
}
export type Payer = { obligation_id: string; party_type: Party; party_id: string | null; party: string; net: string };
/** Who really paid an amount (the person, or a company for the person), after refunds. */
export const paidBy = (q: Q, obligationIds: string[]) => (obligationIds.length ? rows<Payer>(q, sql`
  select l.obligation_id, p.party_type, p.party_id, ${partyNameSql("p")} as party, sum(case p.kind when 'PAYMENT' then l.amount else -l.amount end) as net from allocations l join payments p on p.id = l.payment_id
  where p.status = 'CONFIRMED' and l.obligation_id in (${sql.join(obligationIds.map((x) => sql`${x}::uuid`), sql`, `)}) group by l.obligation_id, p.party_type, p.party_id, p.party_label having sum(case p.kind when 'PAYMENT' then l.amount else -l.amount end) > 0`) : Promise.resolve([]));
/** Gives back an advance, or the part of it that nobody used. */
export async function returnAdvance(c: Ctx, i: { paymentId: string; amount: string; method: PaymentInput["method"]; accountId: string; paidOn: string; bankRef?: string | null; reason: string; idempotencyKey: string }) {
  need(c, "finance.confirm");
  if (!i.reason.trim()) throw new AppError("Please write the reason");
  if (!isPos(i.amount)) throw new AppError("Enter an amount above zero");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.paidOn) || i.paidOn > today()) throw new AppError("The payment date cannot be in the future");
  if (i.method === "BANK_TRANSFER" && !i.bankRef?.trim()) throw new AppError("Enter the bank or slip reference");
  return db.transaction(async (tx) => {
    const [dup] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, i.idempotencyKey));
    if (dup) return dup;
    const p = one(await tx.select().from(s.payments).where(eq(s.payments.id, i.paymentId)).for("update")), [x] = await rows<{ unallocated: string }>(tx, sql`select unallocated from v_payments where id = ${p.id}`);
    if (p.status !== "CONFIRMED" || p.kind !== "PAYMENT") throw new AppError("Only a confirmed payment can be distributed");
    if (cmp(i.amount, x.unallocated) > 0) throw new AppError("Only {max} of this advance is not used", 400, { max: fmt(x.unallocated, p.currency) });
    const acc = one(await tx.select().from(s.accounts).where(eq(s.accounts.id, i.accountId)));
    if (acc.currency !== p.currency) throw new AppError("This cash box or bank account uses another currency");
    const [r] = await tx.insert(s.payments).values({ number: await nextNumber(tx, "TRX"), kind: "REFUND", refundOf: p.id, direction: p.direction === "IN" ? "OUT" : "IN", partyType: p.partyType, partyId: p.partyId, partyLabel: p.partyLabel, forCandidateId: p.forCandidateId, amount: i.amount, currency: p.currency, method: i.method, accountId: i.accountId, paidOn: i.paidOn, bankRef: i.bankRef?.trim() || null, note: i.reason.trim(), collectedBy: c.user.id, enteredBy: c.user.id, idempotencyKey: i.idempotencyKey }).returning();
    await audit(tx, c, { action: "ADVANCE_GIVEN_BACK", entity: "payment", entityId: p.id, summary: `${p.number} → ${r.number} ${fmt(r.amount, r.currency)}`, after: { reason: i.reason } });
    return confirmInside(tx, c, r.id);
  });
}
/** Uses an unallocated credit for an open amount of the same party. */
export async function allocateCredit(c: Ctx, paymentId: string, obligationId: string, amount: string) {
  need(c, "finance.confirm");
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(s.payments).where(eq(s.payments.id, paymentId)).for("update");
    if (!p || p.status !== "CONFIRMED" || p.kind !== "PAYMENT") throw new AppError("Only a confirmed payment can be distributed");
    const o = await obligation(tx, obligationId);
    if (cmp(amount, o.balance) > 0) throw new AppError("This is more than the remaining balance");
    const [old] = await tx.select().from(s.allocations).where(and(eq(s.allocations.paymentId, paymentId), eq(s.allocations.obligationId, obligationId)));
    if (old) await tx.delete(s.allocations).where(eq(s.allocations.id, old.id));
    await tx.insert(s.allocations).values({ paymentId, obligationId, amount: add(amount, old?.amount), createdBy: c.user.id });
    await audit(tx, c, { action: "CREDIT_USED", entity: "payment", entityId: paymentId, summary: `${p.number} → ${o.ref} ${fmt(amount, p.currency)}` });
  });
}
export async function paymentDetail(c: Ctx, id: string) {
  const p = one(await db.select().from(s.payments).where(eq(s.payments.id, id)));
  if (!can(c, "finance.view")) {
    const mine = !c.staff && p.status === "CONFIRMED" && !!p.partyId && p.partyId === { AGENCY: c.user.agencyId, EMPLOYER: c.user.employerId, CANDIDATE: c.user.candidateId, SUPPLIER: null, STAFF: null, VENDOR: null }[p.partyType];
    if (!mine && (!c.staff || !can(c, "finance.record") || p.direction !== "IN")) throw notFound();
    if (mine) { /* his own receipt */ } else
    if (p.partyType === "CANDIDATE" && p.partyId) await candidateInScope(c, p.partyId); else if (p.forCandidateId) await candidateInScope(c, p.forCandidateId); else if (p.enteredBy !== c.user.id) throw notFound();
  } else if (p.direction === "OUT" && p.kind === "PAYMENT") needAny(c, "finance.costs");
  const parts = await rows<{ amount: string; obligationId: string; ref: string; description: string; candidate: string | null; candidateRef: string | null; balance: string; total: string; settled: string; own: boolean }>(db, sql`
    select l.amount, (v.party_type = ${p.partyType} and v.party_id is not distinct from ${p.partyId}) as own, v.id as "obligationId", v.ref, v.description, concat_ws(' ', k.first_name, k.second_name, k.last_name) as candidate, k.ref as "candidateRef", v.balance, v.amount as total, v.settled
    from allocations l join v_obligations v on v.id = l.obligation_id left join candidates k on k.id = v.candidate_id where l.payment_id = ${id} order by v.created_at`);
  const [{ unallocated, returned }] = await rows<{ unallocated: string; returned: string }>(db, sql`select unallocated, returned from v_payments where id = ${id}`);
  const who = await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, [p.collectedBy, p.enteredBy, p.confirmedBy, p.closedBy].filter((x): x is string => !!x)));
  const name = (x: string | null) => who.find((w) => w.id === x)?.name ?? "—";
  const [account] = await db.select().from(s.accounts).where(eq(s.accounts.id, p.accountId));
  // For the payer's own amounts only: price, additional amounts, what was paid before this payment and what is left after it.
  const own = [...new Set(parts.filter((x) => x.own).map((x) => x.obligationId))], seen = p.confirmedAt ?? new Date();
  const statement = own.length && p.direction === "IN" && p.kind === "PAYMENT" ? (await rows<{ original: string; additional: string; total: string; adv: string; inst: string; other: string; now: string }>(db, sql`
    with ob as (select id, agreed_amount from obligations where id in (${sql.join(own.map((x) => sql`${x}::uuid`), sql`, `)})),
    pay as (select l.amount, x.id, x.is_advance, x.pay_type, x.paid_on, x.created_at from allocations l join payments x on x.id = l.payment_id where l.obligation_id in (select id from ob) and x.status = 'CONFIRMED' and x.kind = 'PAYMENT')
    select (select sum(agreed_amount) from ob) as original,
      coalesce((select sum(delta) from obligation_adjustments j where j.obligation_id in (select id from ob) and j.kind = 'ADDITIONAL' and j.created_at <= ${seen}), 0) as additional,
      (select sum(agreed_amount) from ob) + coalesce((select sum(delta) from obligation_adjustments j where j.obligation_id in (select id from ob) and j.created_at <= ${seen}), 0) as total,
      coalesce((select sum(amount) from pay where id <> ${id} and (paid_on, created_at) < (${p.paidOn}::date, ${p.createdAt}) and (is_advance or pay_type = 'ADVANCE')), 0) as adv,
      coalesce((select sum(amount) from pay where id <> ${id} and (paid_on, created_at) < (${p.paidOn}::date, ${p.createdAt}) and not is_advance and pay_type = 'INSTALLMENT'), 0) as inst,
      coalesce((select sum(amount) from pay where id <> ${id} and (paid_on, created_at) < (${p.paidOn}::date, ${p.createdAt}) and not is_advance and pay_type is distinct from 'INSTALLMENT' and pay_type is distinct from 'ADVANCE'), 0) as other,
      coalesce((select sum(l.amount) from allocations l where l.payment_id = ${id} and l.obligation_id in (select id from ob)), 0) as now`))[0] : null;
  const sofar = statement ? (() => { const before = add(statement.adv, statement.inst, statement.other), after = add(before, statement.now); return { ...statement, before, after, remaining: sub(statement.total, after) }; })() : null;
  return { payment: p, sofar, parts, unallocated, returned, forCandidate: p.forCandidateId ? await partyName(db, "CANDIDATE", p.forCandidateId) : null, party: await partyName(db, p.partyType, p.partyId, p.partyLabel), account: account?.name ?? "—", collectedBy: name(p.collectedBy), enteredBy: name(p.enteredBy), confirmedBy: name(p.confirmedBy), closedBy: name(p.closedBy) };
}

/* ================= accounts of one candidate / one business ================= */
export type Line = { currency: string; charged: string; settled: string; pending: string; balance: string };
/** Adds rows up per currency. Two currencies are never added together. */
export function byCurrency(list: Pick<ObligationRow, "currency" | "amount" | "settled" | "pending" | "balance">[]): Line[] {
  const m = new Map<string, Line>();
  for (const o of list) {
    const x = m.get(o.currency) ?? { currency: o.currency, charged: "0.000", settled: "0.000", pending: "0.000", balance: "0.000" };
    m.set(o.currency, { currency: o.currency, charged: add(x.charged, o.amount), settled: add(x.settled, o.settled), pending: add(x.pending, o.pending), balance: add(x.balance, o.balance) });
  }
  return [...m.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
export async function candidateAccount(c: Ctx, candidateId: string) {
  await candidateInScope(c, candidateId);
  const costs = c.staff && can(c, "finance.costs");
  const all = await getObligations(db, sql`v.candidate_id = ${candidateId} and (v.direction = 'IN' ${costs ? sql`or true` : sql``})`);
  // What an employer pays is company finance; ordinary staff only see what the candidate or agency owes.
  const visible = c.staff ? (can(c, "finance.view") ? all : all.filter((o) => o.partyType !== "EMPLOYER")) : all.filter((o) => (c.user.agencyId ? o.partyType === "AGENCY" && o.partyId === c.user.agencyId : o.partyType === "CANDIDATE"));
  const apps = await db.select().from(s.applications).where(eq(s.applications.candidateId, candidateId)).orderBy(asc(s.applications.createdAt));
  // Staff without a money right see no money at all.
  if (c.staff && !can(c, "finance.record") && !can(c, "finance.view")) return { hidden: true, summary: [], obligations: [], applications: apps, missing: [], payments: [], credit: [], plans: [], costs: false, profit: [], changes: [] as AmountChange[] };
  const missing = apps.filter((a) => !["REJECTED", "CANCELLED"].includes(a.stage)).flatMap((a) => chargesFor(a).filter((x) => (x.direction === "IN" || costs) && (x.key !== "employer" || can(c, "finance.view")) && !all.some((o) => o.applicationId === a.id && o.partyType === x.partyType && o.category === x.category && o.status === "ACTIVE")).map((x) => ({ applicationId: a.id, ref: a.ref, party: x.key })));
  const pays = await rows<{ id: string; number: string; receipt_no: string | null; direction: string; kind: string; amount: string; part: string; currency: string; paid_on: string; method: string; status: string; party_type: Party; party_id: string | null; party: string; own: boolean; is_advance: boolean; bank_ref: string | null; note: string | null; entered: string | null; created_at: string; unlinked: boolean; pay_type: string | null }>(db, sql`
    select p.id, p.number, p.receipt_no, p.direction, p.kind, p.amount, p.party_id, p.is_advance, p.pay_type, p.bank_ref, p.note, p.created_at, (select name from users where id = p.entered_by) as entered,
      coalesce(bool_or(o.party_type = 'CANDIDATE'), false) or (p.party_type = 'CANDIDATE' and p.party_id = ${candidateId}) as own,
      count(o.id) = 0 as unlinked, case when count(o.id) = 0 then p.amount else sum(l.amount) filter (where o.id is not null) end as part,
      p.currency, p.paid_on, p.method, p.status, p.party_type, ${partyNameSql("p")} as party
    from payments p left join allocations l on l.payment_id = p.id left join obligations o on o.id = l.obligation_id and o.candidate_id = ${candidateId} ${costs ? sql`` : sql`and o.direction = 'IN'`}
    where p.id in (select l2.payment_id from allocations l2 join obligations o2 on o2.id = l2.obligation_id where o2.candidate_id = ${candidateId} ${costs ? sql`` : sql`and o2.direction = 'IN'`})
       or (p.party_type = 'CANDIDATE' and p.party_id = ${candidateId}) or (p.for_candidate_id = ${candidateId} ${costs ? sql`` : sql`and p.direction = 'IN'`})
    group by p.id order by p.paid_on desc, p.created_at desc`);
  const credit = c.staff ? (await waitingAdvances(db, sql`(p.party_type = 'CANDIDATE' and p.party_id = ${candidateId}) or p.for_candidate_id = ${candidateId}`)).filter((x) => costs || x.direction === "IN") : [], plans = await plansOf(db, visible.map((o) => o.id));
  // The person's own amounts, per currency: agreed, paid (advance and the rest), waiting, remaining. Only confirmed money counts.
  const summary = await rows<{ currency: string; original: string; additional: string; agreed: string; paid: string; advance: string; installments: string; pending: string; balance: string }>(db, sql`
    select v.currency, sum(v.agreed_amount) as original, sum(v.amount) as agreed, sum(v.settled) as paid, sum(v.pending) as pending, sum(v.balance) as balance,
      coalesce((select sum(j.delta) from obligation_adjustments j join obligations o on o.id = j.obligation_id where o.candidate_id = ${candidateId} and o.party_type = 'CANDIDATE' and o.direction = 'IN' and o.status = 'ACTIVE' and o.mode = 'PAID' and o.currency = v.currency and j.kind = 'ADDITIONAL'), 0) as additional,
      coalesce((select sum(l.amount) from allocations l join payments p on p.id = l.payment_id join obligations o on o.id = l.obligation_id where o.candidate_id = ${candidateId} and o.party_type = 'CANDIDATE' and o.direction = 'IN' and o.status = 'ACTIVE' and o.currency = v.currency and p.status = 'CONFIRMED' and p.is_advance), 0) as advance,
      coalesce((select sum(l.amount) from allocations l join payments p on p.id = l.payment_id join obligations o on o.id = l.obligation_id where o.candidate_id = ${candidateId} and o.party_type = 'CANDIDATE' and o.direction = 'IN' and o.status = 'ACTIVE' and o.currency = v.currency and p.status = 'CONFIRMED' and not p.is_advance and p.pay_type = 'INSTALLMENT'), 0) as installments
    from v_obligations v where v.candidate_id = ${candidateId} and v.party_type = 'CANDIDATE' and v.direction = 'IN' and v.status = 'ACTIVE' and v.mode = 'PAID' group by 1 order by 1`);
  return { hidden: false, summary: c.staff || !c.user.agencyId ? summary : [], obligations: visible, applications: apps, missing, payments: c.staff ? pays : pays.filter((p) => (c.user.agencyId ? p.party_type === "AGENCY" && p.party_id === c.user.agencyId : p.own)), credit, plans, costs, profit: costs ? profitOf(visible) : [], changes: c.staff || !c.user.agencyId ? await amountChanges(db, visible.filter((o) => o.partyType === "CANDIDATE").map((o) => o.id)) : [] };
}
export function profitOf(list: ObligationRow[]) {
  const cur = [...new Set(list.map((o) => o.currency))].sort();
  return cur.map((currency) => {
    const x = list.filter((o) => o.currency === currency), sum = (f: (o: ObligationRow) => boolean, k: "amount" | "settled") => add(...x.filter(f).map((o) => o[k]));
    const inn = (o: ObligationRow) => o.direction === "IN", out = (o: ObligationRow) => o.direction === "OUT", due = (o: ObligationRow) => !!o.recognisedOn;
    return { currency, expected: sub(sum(inn, "amount"), sum(out, "amount")), earned: sub(sum((o) => inn(o) && due(o), "amount"), sum((o) => out(o) && due(o), "amount")), cash: sub(sum(inn, "settled"), sum(out, "settled")) };
  });
}
export type Advance = { id: string; number: string; receipt_no: string | null; direction: "IN" | "OUT"; party_type: Party; party_id: string | null; party: string; for_candidate_id: string | null; for_candidate: string | null; currency: string; amount: string; allocated: string; returned: string; unallocated: string; paid_on: string };
/** Advances: money received or paid that is not used for any amount yet. */
export const waitingAdvances = (q: Q, where: SQL) => rows<Advance>(q, sql`
  select p.id, p.number, p.receipt_no, p.direction, p.party_type, p.party_id, ${partyNameSql("p")} as party, p.for_candidate_id, (select concat_ws(' ', first_name, second_name, last_name) from candidates where id = p.for_candidate_id) as for_candidate, p.currency, p.amount, p.allocated, p.returned, p.unallocated, p.paid_on
  from v_payments p where p.status = 'CONFIRMED' and p.kind = 'PAYMENT' and p.unallocated > 0 and (${where}) order by p.paid_on, p.created_at`);
export async function unallocatedCredit(q: Q, type: Party, id: string) {
  return rows<{ id: string; number: string; currency: string; unallocated: string; paid_on: string }>(q, sql`select id, number, currency, unallocated, paid_on from v_payments where party_type = ${type} and party_id = ${id} and status = 'CONFIRMED' and kind = 'PAYMENT' and unallocated > 0 order by paid_on`);
}
export async function partyAccount(c: Ctx, type: Exclude<Party, "CANDIDATE" | "STAFF" | "VENDOR">, id: string) {
  if (c.staff) { need(c, "finance.view"); if (type === "SUPPLIER") need(c, "finance.costs"); }
  else if (!(type === "AGENCY" && c.user.agencyId === id) && !(type === "EMPLOYER" && c.user.employerId === id)) throw notFound();
  const list = await getObligations(db, sql`v.party_type = ${type} and v.party_id = ${id}`, sql`v.created_at desc`);
  const names = await rows<{ id: string; name: string; ref: string; stage: string | null }>(db, sql`select k.id, concat_ws(' ', k.first_name, k.second_name, k.last_name) as name, k.ref, null as stage from candidates k where k.id in (select candidate_id from obligations where party_type = ${type} and party_id = ${id})`);
  const payments = await rows<{ id: string; number: string; receipt_no: string | null; direction: string; kind: string; amount: string; unallocated: string; currency: string; paid_on: string; method: string; status: string; for_candidate_id: string | null; for_candidate: string | null }>(db, sql`select p.id, p.number, p.receipt_no, p.direction, p.kind, p.amount, p.unallocated, p.currency, p.paid_on, p.method, p.status, p.for_candidate_id, (select concat_ws(' ', first_name, second_name, last_name) from candidates where id = p.for_candidate_id) as for_candidate from v_payments p where p.party_type = ${type} and p.party_id = ${id} order by p.paid_on desc, p.created_at desc`);
  const col = sql.raw({ AGENCY: "agency_id", SUPPLIER: "recruiter_id", EMPLOYER: "employer_id" }[type]);
  const [counts] = await rows<{ total: number; active: number; completed: number; closed: number }>(db, sql`
    select count(distinct candidate_id)::int as total, count(distinct candidate_id) filter (where stage not in ('COMPLETED','REJECTED','CANCELLED'))::int as active,
           count(distinct candidate_id) filter (where stage = 'COMPLETED')::int as completed, count(distinct candidate_id) filter (where stage in ('REJECTED','CANCELLED'))::int as closed from applications where ${col} = ${id}`);
  const profit = c.staff && can(c, "finance.costs") ? await rows<{ currency: string; income: string; cost: string }>(db, sql`
    select v.currency, coalesce(sum(v.amount) filter (where v.direction = 'IN'), 0) as income, coalesce(sum(v.amount) filter (where v.direction = 'OUT'), 0) as cost
    from v_obligations v join applications a on a.id = v.application_id where a.${col} = ${id} group by v.currency order by 1`) : [];
  return { obligations: list.map((o) => ({ ...o, candidate: names.find((n) => n.id === o.candidateId) ?? null })), totals: byCurrency(list), payments, counts, profit: profit.map((p) => ({ ...p, profit: sub(p.income, p.cost) })), credit: await waitingAdvances(db, sql`p.party_type = ${type} and p.party_id = ${id}`), plans: await plansOf(db, list.map((o) => o.id)) };
}

/* ================= invoices ================= */
export async function draftInvoice(c: Ctx, obligationIds: string[], opts: { dueDate?: string | null; notes?: string | null } = {}) {
  need(c, "finance.invoice");
  if (!obligationIds.length) throw new AppError("Choose what to invoice");
  return db.transaction(async (tx) => {
    await tx.select().from(s.obligations).where(inArray(s.obligations.id, obligationIds)).for("update");
    const list = await getObligations(tx, sql`v.id in (${sql.join(obligationIds.map((x) => sql`${x}::uuid`), sql`, `)})`);
    if (list.length !== obligationIds.length) throw notFound();
    const f = list[0];
    if (list.some((o) => o.direction !== "IN" || o.status !== "ACTIVE" || !isPos(o.amount))) throw new AppError("Only an open amount owed to us can be invoiced");
    if (list.some((o) => o.partyId !== f.partyId || o.currency !== f.currency)) throw new AppError("One invoice has one customer and one currency");
    // Only the part no invoice asks for yet: after an additional amount, the new invoice asks for that amount only.
    const open = await Promise.all(list.map(async (o) => { const done = await invoicedNet(tx, o.id); return { o, rest: sub(o.amount, done), extra: isPos(done) }; }));
    if (open.some((x) => !isPos(x.rest))) throw new AppError("An invoice uses this amount. Cancel it or issue a credit note first");
    const [inv] = await tx.insert(s.invoices).values({ partyType: f.partyType, partyId: f.partyId!, candidateId: list.every((o) => o.candidateId === f.candidateId) ? f.candidateId : null, currency: f.currency, dueDate: opts.dueDate || null, notes: opts.notes || null, createdBy: c.user.id }).returning();
    await tx.insert(s.invoiceLines).values(open.map((x, sort) => ({ invoiceId: inv.id, obligationId: x.o.id, description: x.extra ? `${x.o.description} · Additional amount` : x.o.description, amount: x.rest, sort })));
    await audit(tx, c, { action: "INVOICE_DRAFTED", entity: "invoice", entityId: inv.id, after: { obligations: list.map((o) => o.ref) } });
    return inv;
  });
}
/** An invoice that asks for a part of an agreed amount, such as the advance. Several are possible, but together never more than the amount. */
export async function draftAdvanceInvoice(c: Ctx, obligationId: string, amount: string, opts: { dueDate?: string | null } = {}) {
  need(c, "finance.invoice");
  if (!isPos(amount)) throw new AppError("Enter an amount above zero");
  return db.transaction(async (tx) => {
    await tx.select().from(s.obligations).where(eq(s.obligations.id, obligationId)).for("update");
    const o = await obligation(tx, obligationId);
    if (o.direction !== "IN" || o.status !== "ACTIVE" || o.mode !== "PAID" || !isPos(o.amount)) throw new AppError("Only an open amount owed to us can be invoiced");
    const live = await rows<{ type: string; amount: string }>(tx, sql`select i.type, l.amount from invoice_lines l join invoices i on i.id = l.invoice_id where l.obligation_id = ${obligationId} and i.status in ('DRAFT','ISSUED') and i.type <> 'CREDIT_NOTE'`);
    if (live.some((x) => x.type === "INVOICE")) throw new AppError("This amount already has a full invoice");
    const asked = add(...live.map((x) => x.amount));
    if (cmp(add(asked, amount), o.amount) > 0) throw new AppError("Advance invoices would be more than the agreed amount. Already asked: {asked}", 400, { asked: fmt(asked, o.currency) });
    const [inv] = await tx.insert(s.invoices).values({ type: "ADVANCE", partyType: o.partyType, partyId: o.partyId!, candidateId: o.candidateId, currency: o.currency, dueDate: opts.dueDate || null, createdBy: c.user.id }).returning();
    await tx.insert(s.invoiceLines).values({ invoiceId: inv.id, obligationId, description: `Advance: ${o.description}`, amount, sort: 0 });
    await audit(tx, c, { action: "ADVANCE_INVOICE_DRAFTED", entity: "invoice", entityId: inv.id, summary: `${o.ref} ${fmt(amount, o.currency)}`, after: { obligation: o.ref, amount } });
    return inv;
  });
}
export async function updateDraft(c: Ctx, id: string, i: { dueDate?: string | null; notes?: string | null; lines: { id: string; description: string }[] }) {
  need(c, "finance.invoice");
  await db.transaction(async (tx) => {
    const inv = one(await tx.select().from(s.invoices).where(eq(s.invoices.id, id)).for("update"));
    if (inv.status !== "DRAFT") throw new AppError("An issued invoice is never edited. Cancel it or issue a credit note");
    await tx.update(s.invoices).set({ dueDate: i.dueDate || null, notes: i.notes || null }).where(eq(s.invoices.id, id));
    for (const l of i.lines) if (l.description.trim()) await tx.update(s.invoiceLines).set({ description: l.description.trim() }).where(and(eq(s.invoiceLines.id, l.id), eq(s.invoiceLines.invoiceId, id)));
    await audit(tx, c, { action: "INVOICE_EDITED", entity: "invoice", entityId: id });
  });
}
const land = (code: string | null) => code && (new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code);
async function snapshotFor(q: Q, c: Ctx, inv: typeof s.invoices.$inferSelect): Promise<s.InvoiceSnapshot> {
  const co = await company(q);
  let party = { name: "", ref: "", address: "", email: "", phone: "" };
  if (inv.partyType === "CANDIDATE") { const k = one(await q.select().from(s.candidates).where(eq(s.candidates.id, inv.partyId))); party = { name: await partyName(q, "CANDIDATE", k.id), ref: k.ref, address: [k.address, k.city, land(k.residenceCountry)].filter(Boolean).join(", "), email: k.email ?? "", phone: k.phone ?? "" }; }
  else { const t = inv.partyType === "AGENCY" ? s.agencies : s.employers; const k = one(await q.select().from(t).where(eq(t.id, inv.partyId))); party = { name: k.name, ref: "", address: [k.address, k.city, land(k.countryCode)].filter(Boolean).join(", "), email: k.email ?? "", phone: k.phone ?? "" }; }
  return { company: { name: co.name, address: co.address, email: co.email, phone: co.phone, website: co.website, taxId: co.taxId }, party, tax: co.taxRate && co.taxLabel ? { label: co.taxLabel, rate: co.taxRate } : null, issuedBy: c.user.name };
}
export async function issueInvoice(c: Ctx, id: string) {
  need(c, "finance.invoice");
  return db.transaction(async (tx) => {
    const inv = one(await tx.select().from(s.invoices).where(eq(s.invoices.id, id)).for("update"));
    if (inv.status !== "DRAFT") throw new AppError("This invoice was already issued");
    const lines = await tx.select().from(s.invoiceLines).where(eq(s.invoiceLines.invoiceId, id));
    for (const l of lines) { const o = await obligation(tx, l.obligationId); if (o.status !== "ACTIVE" || (inv.type === "ADVANCE" ? cmp(l.amount, o.amount) > 0 : cmp(o.amount, await invoicedNet(tx, o.id)) !== 0)) throw new AppError("The agreed amount changed. Create a new draft"); }
    const [r] = await tx.update(s.invoices).set({ status: "ISSUED", number: await nextNumber(tx, INVOICE_PREFIX[inv.partyType] ?? "INV"), issueDate: today(), issuedAt: new Date(), issuedBy: c.user.id, snapshot: await snapshotFor(tx, c, inv) }).where(eq(s.invoices.id, id)).returning();
    await audit(tx, c, { action: "INVOICE_ISSUED", entity: "invoice", entityId: id, summary: r.number! });
    return r;
  });
}
export async function cancelInvoice(c: Ctx, id: string, reason: string) {
  need(c, "finance.invoice");
  if (!reason.trim()) throw new AppError("Please write the reason");
  await db.transaction(async (tx) => {
    const inv = one(await tx.select().from(s.invoices).where(eq(s.invoices.id, id)).for("update"));
    if (inv.status === "DRAFT") await tx.update(s.invoices).set({ status: "DISCARDED", cancelledAt: new Date(), cancelReason: reason.trim() }).where(eq(s.invoices.id, id));
    else if (inv.status === "ISSUED") await tx.update(s.invoices).set({ status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason.trim() }).where(eq(s.invoices.id, id));
    else throw new AppError("This invoice is already closed");
    await audit(tx, c, { action: "INVOICE_CANCELLED", entity: "invoice", entityId: id, summary: inv.number ?? "draft", after: { reason } });
  });
}
/** Lowers what the customer owes and keeps the issued invoice untouched. */
export async function creditNote(c: Ctx, invoiceId: string, obligationId: string, amount: string, reason: string) {
  need(c, "finance.invoice", "finance.adjust");
  if (!reason.trim()) throw new AppError("Please write the reason");
  if (!isPos(amount)) throw new AppError("Enter an amount above zero");
  const [src] = await db.select({ type: s.invoices.type }).from(s.invoices).where(eq(s.invoices.id, invoiceId));
  if (src?.type === "ADVANCE") throw new AppError("An advance invoice is cancelled, not credited");
  return db.transaction(async (tx) => {
    const inv = one(await tx.select().from(s.invoices).where(and(eq(s.invoices.id, invoiceId), eq(s.invoices.status, "ISSUED"), eq(s.invoices.type, "INVOICE"))).for("update"));
    one(await tx.select().from(s.invoiceLines).where(and(eq(s.invoiceLines.invoiceId, invoiceId), eq(s.invoiceLines.obligationId, obligationId))));
    const o = await obligation(tx, obligationId);
    if (cmp(amount, o.amount) > 0) throw new AppError("The credit is larger than the invoice");
    await tx.insert(s.obligationAdjustments).values({ obligationId, delta: sub("0", amount), reason: `Credit note for ${inv.number}: ${reason.trim()}`, effectiveOn: today(), createdBy: c.user.id });
    await fitPlan(tx, c, obligationId);
    const [cn] = await tx.insert(s.invoices).values({ type: "CREDIT_NOTE", partyType: inv.partyType, partyId: inv.partyId, candidateId: inv.candidateId, currency: inv.currency, creditsInvoiceId: inv.id, notes: reason.trim(), createdBy: c.user.id }).returning();
    await tx.insert(s.invoiceLines).values({ invoiceId: cn.id, obligationId, description: `Credit for ${inv.number}`, amount });
    const [r] = await tx.update(s.invoices).set({ status: "ISSUED", number: await nextNumber(tx, "CN"), issueDate: today(), issuedAt: new Date(), issuedBy: c.user.id, snapshot: await snapshotFor(tx, c, inv) }).where(eq(s.invoices.id, cn.id)).returning();
    await audit(tx, c, { action: "CREDIT_NOTE_ISSUED", entity: "invoice", entityId: r.id, summary: `${r.number} → ${inv.number} ${fmt(amount, inv.currency)}`, after: { reason } });
    return r;
  });
}
export async function invoiceDetail(c: Ctx, id: string) {
  const inv = one(await db.select().from(s.invoices).where(eq(s.invoices.id, id)));
  if (c.staff) { if (!can(c, "finance.view") && !can(c, "finance.invoice")) { if (inv.partyType !== "CANDIDATE") throw notFound(); await candidateInScope(c, inv.partyId); } }
  else if (inv.status !== "ISSUED" || !((inv.partyType === "CANDIDATE" && inv.partyId === c.user.candidateId) || (inv.partyType === "AGENCY" && inv.partyId === c.user.agencyId) || (inv.partyType === "EMPLOYER" && inv.partyId === c.user.employerId))) throw notFound();
  const lines = await rows<{ id: string; description: string; amount: string; obligationId: string; settled: string; balance: string; candidate: string | null; candidateRef: string | null }>(db, sql`
    select l.id, l.description, l.amount, l.obligation_id as "obligationId", v.settled, v.balance, concat_ws(' ', k.first_name, k.second_name, k.last_name) as candidate, k.ref as "candidateRef"
    from invoice_lines l join v_obligations v on v.id = l.obligation_id left join candidates k on k.id = v.candidate_id where l.invoice_id = ${id} order by l.sort`);
  const credits = await rows<{ id: string; number: string; total: string }>(db, sql`select i.id, i.number, sum(l.amount) as total from invoices i join invoice_lines l on l.invoice_id = i.id where i.credits_invoice_id = ${id} group by i.id`);
  // An advance invoice asks for a part: only money up to that part counts as received on it.
  // Money pays the earliest invoice of an amount first, so two invoices of one amount never both count the same money.
  const before = await rows<{ id: string; n: string }>(db, sql`select l.id, coalesce((select sum(x.amount) from invoice_lines x join invoices i2 on i2.id = x.invoice_id
      where x.obligation_id = l.obligation_id and x.id <> l.id and i2.type = 'INVOICE' and i2.status in ('DRAFT','ISSUED') and i2.created_at < ${inv.createdAt}), 0) as n,
      coalesce((select count(*) from invoice_lines x join invoices i2 on i2.id = x.invoice_id where x.obligation_id = l.obligation_id and x.id <> l.id and i2.type = 'INVOICE' and i2.status in ('DRAFT','ISSUED')), 0) as others
    from invoice_lines l where l.invoice_id = ${id}`) as { id: string; n: string; others?: string }[];
  const shared = new Map(before.map((b) => [b.id, b]));
  const got = (l: (typeof lines)[number]) => { const b = shared.get(l.id); if (!b || !Number(b.others)) return l.settled; const v = sub(l.settled, b.n); return isPos(v) ? min(v, l.amount) : "0"; };
  const part = inv.type === "ADVANCE", total = add(...lines.map((l) => l.amount)), credited = add(...credits.map((x) => x.total)), received = add(...lines.map((l) => (part ? min(l.settled, l.amount) : got(l))));
  const ob = await getObligations(db, sql`v.id in (${sql.join([...new Set(lines.map((l) => l.obligationId)), "00000000-0000-0000-0000-000000000000"].map((x) => sql`${x}::uuid`), sql`, `)})`), agreed = { total: add(...ob.map((o) => o.amount)), settled: add(...ob.map((o) => o.settled)), balance: add(...ob.map((o) => o.balance)) };
  const snapshot = inv.snapshot ?? (await snapshotFor(db, c, inv));
  // The whole account of these amounts: original price, additional amounts, corrections, payments and what is left.
  const ids = ob.map((o) => o.id), changes = await amountChanges(db, ids);
  const sum = (f: (x: AmountChange) => boolean) => add(...changes.filter(f).map((x) => x.delta));
  const statement = { original: add(...ob.map((o) => o.agreedAmount)), additional: sum((x) => x.kind === "ADDITIONAL"), corrections: sum((x) => x.kind === "CORRECTION"), total: agreed.total, paid: agreed.settled, balance: agreed.balance,
    additions: changes.filter((x) => x.kind === "ADDITIONAL"),
    payments: ids.length ? await rows<{ number: string; receipt_no: string | null; paid_on: string; amount: string; method: string; is_advance: boolean; pay_type: string | null }>(db, sql`
      select p.number, p.receipt_no, p.paid_on, sum(case p.kind when 'PAYMENT' then l.amount else -l.amount end) as amount, p.method, p.is_advance, p.pay_type from allocations l join payments p on p.id = l.payment_id
      where p.status = 'CONFIRMED' and l.obligation_id in (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)}) group by p.id order by p.paid_on, p.created_at`) : [] };
  return { invoice: inv, lines, credits, total, credited, received, balance: sub(sub(total, credited), received), snapshot, agreed, statement };
}

/* ================= expenses ================= */
export async function createExpense(c: Ctx, i: { categoryId: string; description: string; vendor?: string | null; amount: string; currency: Currency; incurredOn: string; candidateId?: string | null; applicationId?: string | null; recruiterId?: string | null; idempotencyKey: string }) {
  need(c, "expenses.create");
  if (!isPos(i.amount)) throw new AppError("Enter an amount above zero");
  if (!i.description.trim()) throw new AppError("Write what the expense is for");
  if (i.incurredOn > today()) throw new AppError("The expense date cannot be in the future");
  if (i.candidateId) await candidateInScope(c, i.candidateId);
  return db.transaction(async (tx) => {
    const [e] = await tx.insert(s.expenses).values({ ...i, description: i.description.trim(), vendor: i.vendor || null, candidateId: i.candidateId || null, applicationId: i.applicationId || null, recruiterId: i.recruiterId || null, ref: await nextNumber(tx, "EXP"), createdBy: c.user.id }).onConflictDoNothing({ target: s.expenses.idempotencyKey }).returning();
    if (!e) return one(await tx.select().from(s.expenses).where(eq(s.expenses.idempotencyKey, i.idempotencyKey)));
    await audit(tx, c, { action: "EXPENSE_ENTERED", entity: "expense", entityId: e.id, summary: `${e.ref} ${fmt(e.amount, e.currency)}`, after: e });
    await notify(tx, (await usersWith(tx, "expenses.approve")).filter((x) => x !== c.user.id), "Expense {ref} waits for approval", "/finance/expenses", { ref: e.ref });
    return e;
  });
}
export async function decideExpense(c: Ctx, id: string, approve: boolean, note?: string) {
  need(c, "expenses.approve");
  if (!approve && !note?.trim()) throw new AppError("Please write the reason");
  await db.transaction(async (tx) => {
    const e = one(await tx.select().from(s.expenses).where(eq(s.expenses.id, id)).for("update"));
    if (e.status !== "PENDING") throw new AppError("This expense was already handled");
    const o = approve ? await insertObligation(tx, c, { direction: "OUT", category: "EXPENSE", partyType: "VENDOR", partyId: null, partyLabel: e.vendor || e.description, candidateId: e.candidateId, applicationId: e.applicationId, description: e.description, amount: e.amount, currency: e.currency, recognisedOn: e.incurredOn }) : null;
    await tx.update(s.expenses).set({ status: approve ? "APPROVED" : "REJECTED", obligationId: o?.id ?? null, decidedBy: c.user.id, decidedAt: new Date(), decisionNote: note?.trim() || null }).where(eq(s.expenses.id, id));
    await audit(tx, c, { action: approve ? "EXPENSE_APPROVED" : "EXPENSE_REJECTED", entity: "expense", entityId: id, summary: e.ref, after: { note } });
  });
}
/** Pays one approved amount we owe (expense, salary, supplier). */
export async function payObligation(c: Ctx, id: string, i: Omit<PaymentInput, "direction" | "partyType" | "partyId" | "currency" | "obligationIds">) {
  need(c, "finance.record");
  const o = await obligation(db, id);
  await seeObligation(c, o);
  if (o.status !== "ACTIVE" || !isPos(o.balance)) throw new AppError("Nothing is left to pay");
  if (cmp(i.amount, o.balance) > 0 && o.partyType === "VENDOR") throw new AppError("This is more than the remaining balance");
  return recordPayment(c, { ...i, direction: o.direction, partyType: o.partyType, partyId: o.partyId, partyLabel: o.partyLabel, currency: o.currency, obligationIds: [id] });
}
export async function otherIncome(c: Ctx, i: { description: string; payer: string; amount: string; currency: Currency; method: PaymentInput["method"]; accountId: string; paidOn: string; bankRef?: string | null; idempotencyKey: string }) {
  need(c, "finance.confirm");
  if (!i.description.trim() || !isPos(i.amount)) throw new AppError("Write what the income is for and its amount");
  return db.transaction(async (tx) => {
    const [dup] = await tx.select().from(s.payments).where(eq(s.payments.idempotencyKey, i.idempotencyKey));
    if (dup) return dup;
    const o = await insertObligation(tx, c, { direction: "IN", category: "OTHER_INCOME", partyType: "VENDOR", partyId: null, partyLabel: i.payer || i.description, description: i.description.trim(), amount: i.amount, currency: i.currency, recognisedOn: i.paidOn });
    return recordPayment(c, { direction: "IN", partyType: "VENDOR", partyLabel: i.payer || i.description, amount: i.amount, currency: i.currency, method: i.method, accountId: i.accountId, paidOn: i.paidOn, bankRef: i.bankRef, idempotencyKey: i.idempotencyKey, obligationIds: [o.id], confirmNow: true }, tx);
  });
}

/* ================= payroll ================= */
export async function openPayroll(c: Ctx, month: string) {
  need(c, "payroll.manage");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError("Choose a month");
  return db.transaction(async (tx) => {
    const [made] = await tx.insert(s.payrollRuns).values({ month, createdBy: c.user.id }).onConflictDoNothing().returning();
    const run = made ?? one(await tx.select().from(s.payrollRuns).where(eq(s.payrollRuns.month, month)));
    if (run.status === "DRAFT") {
      const staff = await tx.select().from(s.users).where(and(eq(s.users.status, "ACTIVE"), sql`${s.users.baseSalary} is not null and ${s.users.salaryCurrency} is not null`));
      if (staff.length) await tx.insert(s.payrollItems).values(staff.map((u) => ({ runId: run.id, userId: u.id, currency: u.salaryCurrency!, base: u.baseSalary! }))).onConflictDoNothing();
    }
    if (made) await audit(tx, c, { action: "PAYROLL_OPENED", entity: "payroll", entityId: run.id, summary: month });
    return run;
  });
}
export async function savePayrollItem(c: Ctx, id: string, i: { base: string; commission: string; bonus: string; deduction: string; deductionReason?: string | null }) {
  need(c, "payroll.manage");
  if (isPos(i.deduction) && !i.deductionReason?.trim()) throw new AppError("Please write the reason for the deduction");
  if (cmp(i.deduction, add(i.base, i.commission, i.bonus)) > 0) throw new AppError("The deduction is larger than the salary");
  await db.transaction(async (tx) => {
    const r = one(await tx.select({ i: s.payrollItems, st: s.payrollRuns.status }).from(s.payrollItems).innerJoin(s.payrollRuns, eq(s.payrollRuns.id, s.payrollItems.runId)).where(eq(s.payrollItems.id, id)));
    if (r.st !== "DRAFT") throw new AppError("This month is already approved");
    await tx.update(s.payrollItems).set({ ...i, deductionReason: i.deductionReason?.trim() || null }).where(eq(s.payrollItems.id, id));
    await audit(tx, c, { action: "PAYROLL_EDITED", entity: "payroll", entityId: r.i.runId, before: r.i, after: i });
  });
}
export const netPay = (i: { base: string; commission: string; bonus: string; deduction: string }) => sub(add(i.base, i.commission, i.bonus), i.deduction);
/** Approval creates what we owe each person; advances already paid are taken off automatically. */
export async function approvePayroll(c: Ctx, runId: string) {
  need(c, "payroll.manage", "finance.confirm");
  await db.transaction(async (tx) => {
    const run = one(await tx.select().from(s.payrollRuns).where(eq(s.payrollRuns.id, runId)).for("update"));
    if (run.status !== "DRAFT") throw new AppError("This month is already approved");
    const items = await tx.select().from(s.payrollItems).where(eq(s.payrollItems.runId, runId));
    if (!items.length) throw new AppError("No salaries are set for this month");
    const [y, m] = run.month.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    for (const it of items) {
      const net = netPay(it);
      if (!isPos(net)) continue;
      const o = await insertObligation(tx, c, { direction: "OUT", category: "SALARY", partyType: "STAFF", partyId: it.userId, description: `Salary ${run.month}`, amount: net, currency: it.currency, recognisedOn: last });
      await tx.update(s.payrollItems).set({ obligationId: o.id }).where(eq(s.payrollItems.id, it.id));
      let left = net;
      for (const a of await unallocatedCredit(tx, "STAFF", it.userId)) {
        if (a.currency !== it.currency || !isPos(left)) continue;
        const part = min(left, a.unallocated);
        await tx.insert(s.allocations).values({ paymentId: a.id, obligationId: o.id, amount: part, createdBy: c.user.id });
        left = sub(left, part);
      }
    }
    await tx.update(s.payrollRuns).set({ status: "APPROVED", approvedBy: c.user.id, approvedAt: new Date() }).where(eq(s.payrollRuns.id, runId));
    await audit(tx, c, { action: "PAYROLL_APPROVED", entity: "payroll", entityId: runId, summary: run.month });
  });
}
