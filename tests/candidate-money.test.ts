// The owner's six acceptance tests for the money section of the candidate form, with exact amounts.
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import type { T } from "@/i18n/core";
import { saveService } from "@/server/business";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { registerCandidate } from "@/server/intake";
import { dataset } from "@/server/lists";
import { invoicePdf, receiptPdf } from "@/server/pdf";
import { updateCandidate } from "@/server/people";
import * as R from "@/server/reports";
import { account, fails, key, user } from "./helpers";

let boss: Ctx, clerk: Ctx, recruiter: Ctx, other: Ctx, hr: Ctx, eur: string, svc: string, bare: string, kid = "", ob = "";
const t = ((k: string) => k) as T, n = (v: unknown) => Number(v);
const cash = (amount: string, extra: Partial<F.PaymentInput> = {}) => ({ amount, currency: "EUR" as const, method: "CASH" as const, accountId: eur, paidOn: today(), confirmNow: true, ...extra });
const pay = (c: Ctx, amount: string, extra: Partial<F.PaymentInput> = {}) => F.recordPayment(c, { direction: "IN", partyType: "CANDIDATE", partyId: kid, idempotencyKey: key(), ...cash(amount, extra) });
const summary = async (c: Ctx = boss, id = kid) => { const r = (await F.candidateAccount(c, id)).summary.find((x) => x.currency === "EUR")!; return { agreed: n(r.agreed), paid: n(r.paid), advance: n(r.advance), pending: n(r.pending), balance: n(r.balance) }; };
const eurOf = <X extends { currency: string }>(l: X[]) => l.find((x) => x.currency === "EUR");
let before: { received: number; advances: number; fees: number; monthAdv: number };
const totals = async () => {
  const day = R.rangeOf("day"), m = eurOf(await R.revenueByPeriod("month", R.rangeOf("month")));
  return { received: n(eurOf(await R.cashFlow(day))?.received ?? 0), advances: n(eurOf(await R.advancePayments(day))?.amount ?? 0), fees: n(m?.fees ?? 0), monthAdv: n(m?.advances ?? 0) };
};
const balanced = async () => { for (const r of await R.reconcile()) { expect(n(r.receivable_ledger)).toBe(n(r.receivable_open)); expect(n(r.cash_ledger)).toBe(n(r.cash_payments)); } };

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); recruiter = await user("RECRUITER"); other = await user("RECRUITER"); hr = await user("HR_MANAGER"); eur = await account("EUR");
  svc = (await saveService(boss, { name: "TEST Germany work visa", countryCode: "DE", kind: "RECRUITMENT", active: true })).id;
  bare = (await saveService(boss, { name: "TEST Germany without price", countryCode: "DE", kind: "RECRUITMENT", active: true })).id;
  await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: svc, mode: "PAID", amount: "1800", advance: "300", currency: "EUR" });
  before = await totals();
});

describe("acceptance tests", () => {
  it("1. a new candidate with a fee of 1,800 and an advance of 300: received 300, remaining 1,500", async () => {
    const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Acceptance" }, key: key(), application: { destination: "DE", serviceId: svc }, payment: cash("300", { isAdvance: true }) });
    kid = r.candidate.id; ob = (await F.getObligations(db, sql`v.candidate_id = ${kid} and v.party_type = 'CANDIDATE'`))[0].id;
    expect(r.payment!.status).toBe("CONFIRMED"); expect(r.payment!.isAdvance).toBe(true);
    expect(await summary()).toEqual({ agreed: 1800, paid: 300, advance: 300, pending: 0, balance: 1500 });
    expect(n((await F.obligation(db, ob)).advanceDue)).toBe(300);
  });
  it("2. another payment of 200: received 500, remaining 1,300; the advance is not counted twice", async () => {
    await pay(clerk, "200");
    expect(await summary()).toEqual({ agreed: 1800, paid: 500, advance: 300, pending: 0, balance: 1300 });
  });
  it("3. the final 1,300: received 1,800, remaining 0, Paid in full", async () => {
    await pay(clerk, "1300", { method: "BANK_TRANSFER", bankRef: "TEST-SLIP-1", note: "TEST final" });
    expect(await summary()).toEqual({ agreed: 1800, paid: 1800, advance: 300, pending: 0, balance: 0 });
    expect((await F.obligation(db, ob)).pay_status).toBe("PAID");
  });
  it("4. accounting and reports show the three payments, from the recorded transactions", async () => {
    const now = await totals();
    expect([now.received - before.received, now.advances - before.advances, now.fees - before.fees, now.monthAdv - before.monthAdv]).toEqual([1800, 300, 1800, 300]);
    const list = await import("@/server/lists").then((m) => m.listPayments(clerk, { candidate: kid }));
    expect(list.map((p) => [n(p.amount), p.is_advance, p.status]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([[200, false, "CONFIRMED"], [300, true, "CONFIRMED"], [1300, false, "CONFIRMED"]]);
    expect((await dataset(clerk, "payments", { candidate: kid }, t, "en")).rows).toHaveLength(3);
    const staff = await R.receivedByStaff({ ...R.rangeOf("day"), currency: "EUR" });
    expect([n(staff.find((x) => x.id === boss.user.id)?.advances), n(staff.find((x) => x.id === clerk.user.id)?.confirmed)]).toEqual([300, 1500]);
    expect((await R.outstanding("IN", { currency: "EUR" })).some((x) => x.candidate_id === kid)).toBe(false);
    const svcRow = (await R.profitBy("service", { ...R.rangeOf("month"), currency: "EUR" })).find((x) => x.id === svc)!; expect([n(svcRow.income), n(svcRow.received), n(svcRow.open)]).toEqual([1800, 1800, 0]);
    await balanced();
  });
  it("5. the invoice and the receipts carry the right amounts and the candidate", async () => {
    const inv = await F.draftInvoice(clerk, [ob]); await F.issueInvoice(clerk, inv.id);
    const d = await F.invoiceDetail(clerk, inv.id), k = (await db.select().from(s.candidates).where(eq(s.candidates.id, kid)))[0];
    expect([n(d.total), n(d.received), n(d.balance)]).toEqual([1800, 1800, 0]); expect(d.invoice.number).toMatch(/^IN[CAE]-/); expect(d.lines[0].candidateRef).toBe(k.ref); expect(d.lines[0].candidate).toContain("Acceptance"); expect(d.snapshot.party.name).toContain("Acceptance");
    expect((await F.draftInvoice(clerk, [ob]).catch((e: Error) => e.message))).toMatch(/invoice uses this amount/);
    expect((await invoicePdf(clerk, inv.id, t)).data.subarray(0, 5).toString()).toBe("%PDF-");
    for (const p of (await F.candidateAccount(clerk, kid)).payments) { const r = await F.paymentDetail(clerk, p.id); expect(r.parts[0].candidateRef).toBe(k.ref); expect((await receiptPdf(clerk, p.id, t)).data.subarray(0, 5).toString()).toBe("%PDF-"); }
  });
  it("5b. an advance invoice asks for 300; the full invoice can come later; never more than agreed", async () => {
    const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Advance invoice" }, key: key(), application: { destination: "DE", serviceId: svc } }), o = (await F.getObligations(db, sql`v.candidate_id = ${r.candidate.id}`))[0];
    const a = await F.draftAdvanceInvoice(clerk, o.id, "300"); await F.issueInvoice(clerk, a.id);
    let d = await F.invoiceDetail(clerk, a.id); expect([d.invoice.type, n(d.total), n(d.received), n(d.balance), n(d.agreed.total)]).toEqual(["ADVANCE", 300, 0, 300, 1800]);
    await F.recordPayment(clerk, { direction: "IN", partyType: "CANDIDATE", partyId: r.candidate.id, idempotencyKey: key(), ...cash("500", { isAdvance: true }) });
    d = await F.invoiceDetail(clerk, a.id); expect([n(d.received), n(d.balance), n(d.agreed.settled), n(d.agreed.balance)]).toEqual([300, 0, 500, 1300]);
    await fails(F.draftAdvanceInvoice(clerk, o.id, "1600"), /more than the agreed amount/); await fails(F.creditNote(clerk, a.id, o.id, "100", "TEST"), /cancelled, not credited/);
    const full = await F.draftInvoice(clerk, [o.id]); await fails(F.draftAdvanceInvoice(clerk, o.id, "100"), /already has a full invoice/); expect(full.id).toBeTruthy();
    expect((await invoicePdf(clerk, a.id, t)).data.length).toBeGreaterThan(1000);
  });
  it("6. every payment shows who recorded it; others cannot see or change the money", async () => {
    const pays = (await F.candidateAccount(boss, kid)).payments.map((p) => [n(p.part), p.entered]).sort((a, b) => Number(a[0]) - Number(b[0]));
    const name = async (c: Ctx) => (await db.select().from(s.users).where(eq(s.users.id, c.user.id)))[0].name;
    expect(pays).toEqual([[200, await name(clerk)], [300, await name(boss)], [1300, await name(clerk)]]);
    await fails(F.candidateAccount(other, kid), /Not found/); const seen = await F.candidateAccount(hr, kid); expect([seen.hidden, seen.payments.length, seen.obligations.length, seen.summary.length]).toEqual([true, 0, 0, 0]); await fails(import("@/server/lists").then((m) => m.listPayments(hr, {})), /permission/);
    await fails(F.recordPayment(hr, { direction: "IN", partyType: "CANDIDATE", partyId: kid, idempotencyKey: key(), ...cash("1") }), /permission/);
    const p = (await F.candidateAccount(boss, kid)).payments[0];
    await fails(db.execute(sql`update payments set is_advance = not is_advance where id = ${p.id}`), /PAYMENT_LOCKED/); await fails(db.execute(sql`update payments set amount = 1 where id = ${p.id}`), /PAYMENT_LOCKED/); await fails(db.execute(sql`delete from payments where id = ${p.id}`), /NEVER_DELETED|PAYMENT/);
    const log = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, p.id)); expect(log.map((x) => x.action)).toContain("PAYMENT_RECORDED"); expect(log.every((x) => x.actorLabel)).toBe(true);
  });
});

describe("rules around the form", () => {
  it("a recruiter's payment waits; it counts only after accounting confirms it", async () => {
    const r = await registerCandidate(recruiter, { candidate: { firstName: "TEST", lastName: "Waiting" }, key: key(), application: { destination: "DE", serviceId: svc }, payment: cash("300", { isAdvance: true }) });
    expect(r.payment!.status).toBe("PENDING"); expect(await summary(recruiter, r.candidate.id)).toEqual({ agreed: 1800, paid: 0, advance: 0, pending: 300, balance: 1800 });
    await F.confirmPayment(clerk, r.payment!.id); expect(await summary(recruiter, r.candidate.id)).toEqual({ agreed: 1800, paid: 300, advance: 300, pending: 0, balance: 1500 });
  });
  it("only the manager writes a different price; otherwise nothing at all is saved", async () => {
    await fails(registerCandidate(recruiter, { candidate: { firstName: "TEST", lastName: "Refused price" }, key: key(), application: { destination: "DE", serviceId: svc, special: { amount: "100", currency: "EUR", reason: "TEST" } }, payment: cash("100") }), /Only the manager/);
    expect(await db.select().from(s.candidates).where(eq(s.candidates.lastName, "Refused price"))).toHaveLength(0);
    const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Special price" }, key: key(), application: { destination: "DE", serviceId: bare, special: { amount: "1800", currency: "EUR", advance: "300", reason: "TEST agreed" } }, payment: cash("300", { isAdvance: true }) });
    expect(await summary(boss, r.candidate.id)).toEqual({ agreed: 1800, paid: 300, advance: 300, pending: 0, balance: 1500 });
    await fails(registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Too big" }, key: key(), application: { destination: "DE", serviceId: bare, special: { amount: "100", currency: "EUR", advance: "200", reason: "TEST" } } }), /advance cannot be more/);
  });
  it("a service without a price never becomes zero; the money waits as an advance of the candidate", async () => {
    const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "No price" }, key: key(), application: { destination: "DE", serviceId: bare }, payment: cash("250") });
    const acc = await F.candidateAccount(boss, r.candidate.id); expect(acc.summary).toEqual([]); expect(acc.missing).toHaveLength(1); expect(acc.credit.map((x) => n(x.unallocated))).toEqual([250]);
  });
  it("editing the person's details never changes the money", async () => {
    const was = await summary(), [k] = await db.select().from(s.candidates).where(eq(s.candidates.id, kid));
    await updateCandidate(boss, kid, { firstName: "TEST", lastName: "Acceptance renamed" }, { version: k.version });
    expect(await summary()).toEqual(was);
  });
});
