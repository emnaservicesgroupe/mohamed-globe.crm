import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import { saveBusiness, saveService } from "@/server/business";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { createApplication, createCandidate } from "@/server/people";
import * as R from "@/server/reports";
import { account, fails, key, user } from "./helpers";

let boss: Ctx, clerk: Ctx, staff: Ctx, other: Ctx, eur: string, svc: string, agency: string, employer: string, supplier: string;
const n = (v: string | undefined) => Number(v);
const pay = (c: Ctx, over: Partial<F.PaymentInput>) => F.recordPayment(c, { direction: "IN", partyType: "CANDIDATE", amount: "500", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), idempotencyKey: key(), confirmNow: true, ...over });
const balanced = async () => { for (const r of await R.reconcile()) { expect(n(r.receivable_ledger)).toBe(n(r.receivable_open)); expect(n(r.payable_ledger)).toBe(n(r.payable_open)); expect(n(r.cash_ledger)).toBe(n(r.cash_payments)); } };
const inDays = (d: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
const person = async (name: string, over: object = {}, by = boss) => createCandidate(by, { firstName: name, ...over });
const open = (id: string, over: object = {}, by = boss) => createApplication(by, id, { destination: "IT", serviceId: svc, ...over });
const owes = async (id: string, type: F.Party = "CANDIDATE") => (await F.getObligations(db, sql`v.candidate_id = ${id} and v.party_type = ${type}`))[0];
const advance = async (type: F.Party, id: string) => (await F.waitingAdvances(db, sql`p.party_type = ${type} and p.party_id = ${id}`)).reduce((t, x) => t + n(x.unallocated), 0);
const back = <T extends object>(over: T) => ({ method: "CASH" as const, accountId: eur, paidOn: today(), reason: "TEST", idempotencyKey: key(), ...over });

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); staff = await user("RECRUITER"); other = await user("RECRUITER"); eur = await account("EUR");
  svc = (await saveService(boss, { name: "Italy work contract", countryCode: "IT", kind: "RECRUITMENT", active: true })).id;
  await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: svc, mode: "PAID", amount: "2000", advance: "500", currency: "EUR" });
  agency = (await saveBusiness(boss, "agencies", { name: "TEST Agency" }, undefined, { mode: "PAID", amount: "2500", currency: "EUR" })).id;
  employer = (await saveBusiness(boss, "employers", { name: "TEST Employer" }, undefined, { mode: "PAID", amount: "300", currency: "EUR" })).id;
  supplier = (await saveBusiness(boss, "recruiters", { name: "TEST Supplier" }, undefined, { mode: "PAID", amount: "1000", currency: "EUR" })).id;
});

describe("advances", () => {
  it("a candidate's advance before the application is used by itself when the application opens", async () => {
    const k = await person("Early"); await pay(boss, { partyId: k.id, amount: "400" }); expect(await advance("CANDIDATE", k.id)).toBe(400);
    await open(k.id); const o = await owes(k.id); expect([n(o.settled), n(o.balance), n(o.advanceDue)]).toEqual([400, 1600, 500]); expect(await advance("CANDIDATE", k.id)).toBe(0); await balanced();
  });
  it("each company can give a general advance; it is visible everywhere and never used without a decision", async () => {
    for (const [type, id] of [["AGENCY", agency], ["EMPLOYER", employer], ["SUPPLIER", supplier]] as const) await pay(boss, { partyType: type, partyId: id, amount: "1000", onlyListed: true });
    const k = await person("General", { agencyId: agency, recruiterId: supplier }); await open(k.id, { payer: "AGENCY", employerId: employer });
    for (const [type, id] of [["AGENCY", agency], ["EMPLOYER", employer], ["SUPPLIER", supplier]] as const) expect(await advance(type, id)).toBe(1000);
    const o = await R.financeOverview(boss), credit = (p: string, d: string) => n(o.open.find((x) => x.party_type === p && x.direction === d && x.currency === "EUR")?.credit);
    expect([credit("AGENCY", "IN"), credit("EMPLOYER", "IN"), credit("SUPPLIER", "IN")]).toEqual([1000, 1000, 1000]); expect(o.advances.filter((x) => x.direction === "IN").reduce((t, x) => t + n(x.amount), 0)).toBe(3000);
    const line = (await R.everyAccount("EUR")).find((x) => x.party_id === agency)!; expect([n(line.charged), n(line.received), n(line.open_in), n(line.advance_in)]).toEqual([2500, 0, 2500, 1000]);
    // the manager decides: 1,000 of the agency's advance goes to this candidate
    const [a] = (await F.partyAccount(boss, "AGENCY", agency)).credit; await F.allocateCredit(boss, a.id, (await owes(k.id, "AGENCY")).id, "1000"); expect([n((await owes(k.id, "AGENCY")).balance), await advance("AGENCY", agency)]).toEqual([1500, 0]); await balanced();
  });
  it("a company pays for one candidate: first its own amount for that person, then the person's, and the rest waits for that person only", async () => {
    const k = await person("Sponsored"), stranger = await person("Stranger"); await open(k.id, { employerId: employer }); await open(stranger.id, { employerId: employer });
    const p = await pay(boss, { partyType: "EMPLOYER", partyId: employer, forCandidateId: k.id, amount: "2500" });
    expect([n((await owes(k.id, "EMPLOYER")).balance), n((await owes(k.id)).balance)]).toEqual([0, 0]); expect(n((await F.paymentDetail(boss, p.id)).unallocated)).toBe(200);
    expect([n((await owes(stranger.id, "EMPLOYER")).balance), n((await owes(stranger.id)).balance)]).toEqual([300, 2000]);
    await fails(F.allocateCredit(boss, p.id, (await owes(stranger.id)).id, "100"), /someone else|PARTY_MISMATCH/);
    const acc = await F.candidateAccount(boss, k.id); expect(acc.payments.map((x) => [x.party, n(x.part)])).toEqual([["TEST Employer", 2300]]); expect(n(acc.credit[0].unallocated)).toBe(200); await balanced();
  });
  it("an advance for a candidate who has no application yet is used when it opens; agency, recruitment company and employer alike", async () => {
    for (const [type, id] of [["AGENCY", agency], ["SUPPLIER", supplier], ["EMPLOYER", employer]] as const) {
      const k = await person(`For ${type}`); await pay(boss, { partyType: type, partyId: id, forCandidateId: k.id, amount: "600" }); expect((await F.candidateAccount(boss, k.id)).credit.map((x) => n(x.unallocated))).toEqual([600]);
      await open(k.id); expect([n((await owes(k.id)).settled), n((await owes(k.id)).balance)]).toEqual([600, 1400]);
    } await balanced();
  });
  it("we pay a recruitment company an advance for one candidate and it lowers only that cost", async () => {
    const k = await person("Supplied", { recruiterId: supplier }); await pay(boss, { direction: "OUT", partyType: "SUPPLIER", partyId: supplier, forCandidateId: k.id, amount: "300" });
    await open(k.id, { recruiterId: supplier }); expect([n((await owes(k.id, "SUPPLIER")).balance), n((await owes(k.id)).balance)]).toEqual([700, 2000]); await balanced();
  });
  it("an advance that waits for confirmation counts for nothing, then pays the application opened meanwhile", async () => {
    const k = await person("Waiting", {}, staff), p = await pay(staff, { partyType: "EMPLOYER", partyId: employer, forCandidateId: k.id, amount: "250" }); expect(p.status).toBe("PENDING"); expect((await F.candidateAccount(staff, k.id)).credit).toEqual([]);
    await open(k.id, {}, staff); expect(n((await owes(k.id)).balance)).toBe(2000); await F.confirmPayment(clerk, p.id); expect(n((await owes(k.id)).balance)).toBe(1750); await balanced();
  });
  it("staff may enter it only for their own candidate, and never a general company advance", async () => {
    const k = await person("Mine", {}, staff); await fails(pay(other, { partyType: "EMPLOYER", partyId: employer, forCandidateId: k.id }), /Not found/); await fails(pay(staff, { partyType: "EMPLOYER", partyId: employer }), /permission/);
    await fails(pay(staff, { direction: "OUT", partyType: "SUPPLIER", partyId: supplier, forCandidateId: k.id }), /permission/); await fails(pay(boss, { partyType: "CANDIDATE", partyId: k.id, forCandidateId: k.id }), /Only a company/);
  });
  it("only the unused part can be given back, and then it cannot be used or reversed", async () => {
    const k = await person("Returned"), p = await pay(boss, { partyType: "AGENCY", partyId: agency, forCandidateId: k.id, amount: "900" }), before = (await R.cashFlow(R.rangeOf("day"))).find((x) => x.currency === "EUR")!;
    await fails(F.returnAdvance(staff, back({ paymentId: p.id, amount: "1" })), /permission/); await fails(F.returnAdvance(boss, back({ paymentId: p.id, amount: "901" })), /not used/);
    const same = key(), r = await F.returnAdvance(boss, back({ paymentId: p.id, amount: "300", idempotencyKey: same })); expect((await F.returnAdvance(boss, back({ paymentId: p.id, amount: "300", idempotencyKey: same }))).id).toBe(r.id); expect(r.receiptNo).toMatch(/^RFD-/);
    expect(n((await F.paymentDetail(boss, p.id)).unallocated)).toBe(600); const after = (await R.cashFlow(R.rangeOf("day"))).find((x) => x.currency === "EUR")!; expect([n(after.refunds) - n(before.refunds), n(before.net) - n(after.net)]).toEqual([300, 300]);
    await open(k.id); expect([n((await owes(k.id)).settled), n((await F.paymentDetail(boss, p.id)).unallocated)]).toEqual([600, 0]);
    await fails(F.closePayment(boss, p.id, "REVERSED", "TEST"), /given back|ADVANCE_RETURNED/); await fails(F.returnAdvance(boss, back({ paymentId: p.id, amount: "1" })), /not used/); await balanced();
  });
  it("a refund goes to the one who paid, never more than that one paid", async () => {
    const k = await person("Two payers"); await open(k.id); await pay(boss, { partyId: k.id, amount: "100" }); await pay(boss, { partyType: "EMPLOYER", partyId: employer, forCandidateId: k.id, amount: "700" });
    const o = await owes(k.id); expect(n(o.settled)).toBe(800);
    await fails(F.refund(boss, back({ obligationId: o.id, amount: "101" })), /larger than the money/);
    const r = await F.refund(boss, back({ obligationId: o.id, amount: "700", payer: `EMPLOYER:${employer}` })); expect([r.partyType, r.partyId]).toEqual(["EMPLOYER", employer]); expect(n((await owes(k.id)).settled)).toBe(100);
    await fails(F.refund(boss, back({ obligationId: o.id, amount: "1", payer: `EMPLOYER:${employer}` })), /larger than the money/); await balanced();
  });
  it("outsiders see only their own money", async () => {
    const k = await person("Private", { agencyId: agency }), agent = await user("AGENCY_USER", { agencyId: agency }), self = await user("CANDIDATE_USER", { candidateId: k.id }); await open(k.id);
    const p = await pay(boss, { partyType: "EMPLOYER", partyId: employer, forCandidateId: k.id, amount: "100" }), q = await pay(boss, { partyId: k.id, amount: "50" });
    expect((await F.candidateAccount(agent, k.id)).payments).toEqual([]); expect((await F.candidateAccount(agent, k.id)).credit).toEqual([]); expect((await F.candidateAccount(self, k.id)).payments.length).toBe(2);
    await fails(F.paymentDetail(self, p.id), /Not found/); await fails(F.paymentDetail(agent, q.id), /Not found/); expect((await F.paymentDetail(self, q.id)).payment.id).toBe(q.id);
  });
});

it("the report with everyone's account adds up to the dashboard and the advances list, office suppliers included", async () => {
  const x = await F.createExpense(boss, { categoryId: (await db.select().from(s.expenseCategories).limit(1))[0].id, description: "TEST rent", amount: "400", currency: "EUR", incurredOn: today(), idempotencyKey: key() }); await F.decideExpense(boss, x.id, true);
  const sum = <T,>(l: T[], f: (r: T) => string) => Math.round(l.reduce((t, r) => t + n(f(r)), 0) * 1000), all = await R.everyAccount("EUR"), open = (await R.openBalances()).filter((r) => r.currency === "EUR"), adv = (await R.advanceList()).filter((r) => r.currency === "EUR");
  expect(all.some((r) => r.party_type === "VENDOR" && n(r.open_out) === 400)).toBe(true);
  for (const [d, owed, waiting] of [["IN", "open_in", "advance_in"], ["OUT", "open_out", "advance_out"]] as const) { expect(sum(all, (r) => r[owed])).toBe(sum(open.filter((r) => r.direction === d), (r) => String(n(r.due) + n(r.agreed)))); expect(sum(all, (r) => r[waiting])).toBe(sum(adv.filter((r) => r.direction === d), (r) => r.unallocated)); }
});

describe("installments", () => {
  const plan = (...x: [number, string][]) => x.map(([d, amount]) => ({ dueOn: inDays(d), amount }));
  it("divides the agreed price exactly; money pays the oldest part first; the price and profit stay", async () => {
    const k = await person("Parts"); await open(k.id); const o = await owes(k.id), profit = (await R.profitAndLoss(R.rangeOf("month"))).find((x) => x.currency === "EUR")!.net;
    await fails(F.savePlan(boss, o.id, plan([0, "500"], [30, "500"])), /add up/); await fails(F.savePlan(staff, o.id, plan([0, "2000"])), /permission/); await fails(F.savePlan(boss, o.id, [{ dueOn: "2026-13-45", amount: "2000" }]), /needs a date/);
    await F.savePlan(clerk, o.id, plan([60, "500"], [-5, "500"], [30, "500"], [90, "500"]));
    await pay(boss, { partyId: k.id, amount: "700" }); const parts = (await F.candidateAccount(boss, k.id)).plans; expect(parts.map((x) => [x.no, n(x.paid), n(x.remaining)])).toEqual([[1, 500, 0], [2, 200, 300], [3, 0, 500], [4, 0, 500]]);
    expect(parts.map((x) => x.due_on)).toEqual([inDays(-5), inDays(30), inDays(60), inDays(90)]); expect(n((await owes(k.id)).amount)).toBe(2000); expect((await R.profitAndLoss(R.rangeOf("month"))).find((x) => x.currency === "EUR")!.net).toBe(profit);
  });
  it("late and coming parts reach the dashboard and the report, for money in and money out", async () => {
    const was = await R.installmentTotals(), get = (x: typeof was, d: string, f: "late" | "soon") => n(x.find((r) => r.direction === d && r.currency === "EUR")?.[f] ?? "0"), late0 = n((await R.openBalances()).find((x) => x.party_type === "CANDIDATE" && x.currency === "EUR")?.overdue);
    const k = await person("Dash", { recruiterId: supplier }); await open(k.id, { recruiterId: supplier });
    await F.savePlan(boss, (await owes(k.id)).id, plan([-10, "400"], [10, "600"], [100, "1000"])); await F.savePlan(boss, (await owes(k.id, "SUPPLIER")).id, plan([5, "250"], [40, "750"])); await pay(boss, { partyId: k.id, amount: "100" });
    const now = (await R.financeOverview(boss)).installments; expect([get(now, "IN", "late") - get(was, "IN", "late"), get(now, "IN", "soon") - get(was, "IN", "soon"), get(now, "OUT", "soon") - get(was, "OUT", "soon")]).toEqual([300, 600, 250]);
    expect(n((await R.openBalances()).find((x) => x.party_type === "CANDIDATE" && x.currency === "EUR")!.overdue) - late0).toBe(300);
    const due = (await R.installmentsUntil(inDays(30))).filter((x) => x.candidate_id === k.id); expect(due.map((x) => [x.direction, `${x.no}/${x.count}`, n(x.remaining)])).toEqual([["IN", "1/3", 300], ["OUT", "1/2", 250], ["IN", "2/3", 600]]);
  });
  it("a correction, a cancellation and a new plan keep the parts equal to the amount, and old plans stay in the history", async () => {
    const k = await person("Fit"); await open(k.id); const o = await owes(k.id), sum = async () => (await F.plansOf(db, [o.id])).map((x) => n(x.amount));
    await F.savePlan(boss, o.id, plan([0, "1000"], [30, "600"], [60, "400"])); await F.adjustObligation(boss, o.id, "1500", "TEST"); expect(await sum()).toEqual([1000, 500]); await F.adjustObligation(boss, o.id, "1800", "TEST"); expect(await sum()).toEqual([1000, 800]);
    await F.savePlan(boss, o.id, plan([0, "900"], [30, "900"])); expect(await sum()).toEqual([900, 900]); expect((await db.select().from(s.installments).where(eq(s.installments.obligationId, o.id))).length).toBe(9);
    await fails(db.execute(sql`update installments set amount = 1 where obligation_id = ${o.id}`), /PLAN_LOCKED/); await fails(db.execute(sql`delete from installments where obligation_id = ${o.id}`), /NEVER_DELETED/);
    await F.cancelObligation(boss, o.id, "TEST"); expect(await sum()).toEqual([]); await fails(F.savePlan(boss, o.id, plan([0, "1"])), /open amount/); await balanced();
  });
});
