// The owner's scenario: price 2,000 EUR, advance 300, installments 200 and 400, an additional 100 agreed later, final 1,200.
// Checked in the candidate account, the payment list, invoices, receipts, reports and the ledger.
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
import * as R from "@/server/reports";
import { account, fails, key, user } from "./helpers";

let boss: Ctx, clerk: Ctx, recruiter: Ctx, eur: string, svc: string, kid = "", ob = "";
const t = ((k: string) => k) as T, n = (v: unknown) => Number(v);
const pay = (c: Ctx, amount: string, payType: F.PayType, extra: Partial<F.PaymentInput> = {}) => F.recordPayment(c, { direction: "IN", partyType: "CANDIDATE", partyId: kid, idempotencyKey: key(), amount, currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), confirmNow: true, payType, ...extra });
const summary = async () => { const r = (await F.candidateAccount(boss, kid)).summary.find((x) => x.currency === "EUR")!; return { original: n(r.original), additional: n(r.additional), full: n(r.agreed), paid: n(r.paid), advance: n(r.advance), balance: n(r.balance) }; };
const balanced = async () => { for (const r of await R.reconcile()) { expect(n(r.receivable_ledger)).toBe(n(r.receivable_open)); expect(n(r.cash_ledger)).toBe(n(r.cash_payments)); } };

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); recruiter = await user("RECRUITER"); eur = await account("EUR");
  svc = (await saveService(boss, { name: "TEST Italy seasonal work", countryCode: "IT", kind: "RECRUITMENT", active: true })).id;
  await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: svc, mode: "PAID", amount: "2000", advance: "300", currency: "EUR" });
});

describe("price 2,000 + additional 100, paid in four parts", () => {
  it("the advance of 300 is saved with the new candidate", async () => {
    const r = await registerCandidate(recruiter, { candidate: { firstName: "TEST", lastName: "Additional" }, key: key(), application: { destination: "IT", serviceId: svc }, payment: { amount: "300", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), payType: "ADVANCE" } });
    kid = r.candidate.id; ob = (await F.getObligations(db, sql`v.candidate_id = ${kid} and v.party_type = 'CANDIDATE'`))[0].id;
    expect(r.payment?.status).toBe("PENDING"); // a recruiter's payment waits for accounting
    await F.confirmPayment(clerk, r.payment!.id);
    expect(await summary()).toMatchObject({ original: 2000, additional: 0, full: 2000, paid: 300, advance: 300, balance: 1700 });
    const [p] = await db.select().from(s.payments).where(eq(s.payments.id, r.payment!.id));
    expect(p.payType).toBe("ADVANCE"); expect(p.isAdvance).toBe(true); expect(p.enteredBy).toBe(recruiter.user.id);
  });

  it("two installments of 200 and 400: paid 900, remaining 1,100", async () => {
    await pay(clerk, "200", "INSTALLMENT"); await pay(clerk, "400", "INSTALLMENT");
    expect(await summary()).toMatchObject({ original: 2000, full: 2000, paid: 900, advance: 300, balance: 1100 });
  });

  it("an issued invoice for 2,000 does not stop a later additional amount", async () => {
    const inv = await F.draftInvoice(clerk, [ob]); await F.issueInvoice(clerk, inv.id);
    const d = await F.invoiceDetail(clerk, inv.id);
    expect(n(d.total)).toBe(2000); expect(n(d.statement.original)).toBe(2000); expect(n(d.statement.paid)).toBe(900); expect(n(d.statement.balance)).toBe(1100);
    expect(d.statement.payments.map((p) => [n(p.amount), p.pay_type])).toEqual([[300, "ADVANCE"], [200, "INSTALLMENT"], [400, "INSTALLMENT"]]);
  });

  it("only people who set prices may add an amount; it needs a reason; a double click adds it once", async () => {
    await fails(F.addAdditionalAmount(recruiter, { obligationId: ob, amount: "100", reason: "x", idempotencyKey: key() }), /permission/i);
    await fails(F.addAdditionalAmount(clerk, { obligationId: ob, amount: "100", reason: "x", idempotencyKey: key() }), /permission/i); // accounting corrects, the manager prices
    await fails(F.addAdditionalAmount(boss, { obligationId: ob, amount: "100", reason: " ", idempotencyKey: key() }), /reason/);
    await fails(F.addAdditionalAmount(boss, { obligationId: ob, amount: "0", reason: "x", idempotencyKey: key() }), /above zero/);
    const k = key(), i = { obligationId: ob, amount: "100", reason: "TEST extra translation of documents", idempotencyKey: k };
    const [a, b] = await Promise.all([F.addAdditionalAmount(boss, i), F.addAdditionalAmount(boss, i)]);
    expect(a.id).toBe(b.id);
    expect(await summary()).toMatchObject({ original: 2000, additional: 100, full: 2100, paid: 900, balance: 1200 });
    const [o] = await db.select().from(s.obligations).where(eq(s.obligations.id, ob));
    expect(n(o.agreedAmount)).toBe(2000); // the original agreement is never rewritten
    const ch = (await F.candidateAccount(boss, kid)).changes;
    expect(ch).toHaveLength(1); expect(ch[0]).toMatchObject({ kind: "ADDITIONAL", reason: "TEST extra translation of documents", by: expect.any(String) }); expect(n(ch[0].delta)).toBe(100);
  });

  it("the next invoice asks only for the additional 100, and money is never counted twice across the two invoices", async () => {
    const inv = await F.draftInvoice(clerk, [ob]);
    const d = await F.invoiceDetail(clerk, inv.id);
    expect(n(d.total)).toBe(100); expect(d.lines[0].description).toMatch(/Additional amount/);
    expect(n(d.received)).toBe(0); expect(n(d.statement.total)).toBe(2100); expect(n(d.statement.additional)).toBe(100);
    await F.issueInvoice(clerk, inv.id);
    await fails(F.draftInvoice(clerk, [ob]), /An invoice uses this amount/);
  });

  it("final installment 1,200: total paid 2,100, remaining 0, fully paid", async () => {
    const last = await pay(clerk, "1200", "INSTALLMENT");
    expect(await summary()).toEqual({ original: 2000, additional: 100, full: 2100, paid: 2100, advance: 300, balance: 0 });
    const acc = await F.candidateAccount(boss, kid);
    expect(acc.payments.filter((p) => p.status === "CONFIRMED").map((p) => n(p.part)).sort((x, y) => x - y)).toEqual([200, 300, 400, 1200]);
    expect(acc.obligations.find((o) => o.id === ob)?.pay_status).toBe("PAID");
    // both invoices now show as paid: 2,000 on the first, 100 on the second
    const invs = await db.select().from(s.invoiceLines).where(eq(s.invoiceLines.obligationId, ob));
    const got = await Promise.all(invs.map(async (l) => { const d = await F.invoiceDetail(clerk, l.invoiceId); return [n(d.total), n(d.received), n(d.balance)]; }));
    expect(got.sort((x, y) => y[0] - x[0])).toEqual([[2000, 2000, 0], [100, 100, 0]]);
    expect((await invoicePdf(clerk, invs[0].invoiceId, t)).data.length).toBeGreaterThan(1000);
    expect((await receiptPdf(clerk, last.id, t)).data.length).toBeGreaterThan(1000);
  });

  it("reports see the same money: nothing open, 2,100 billed, the ledger is balanced", async () => {
    expect((await R.outstanding("IN")).some((r) => r.id === ob)).toBe(false);
    const rows = (await dataset(boss, "outstanding-in", {}, t, "en")).cols.map((c) => c.h);
    expect(rows).toEqual(expect.arrayContaining(["Original amount", "Additional amounts"]));
    const [led] = await db.execute<{ n: string }>(sql`select sum(amount) as n from v_ledger where source in ('OBLIGATION','ADJUSTMENT') and ref = (select ref from obligations where id = ${ob})`).then((r) => r.rows);
    // only counted once it is due: if it is due, 2,100; if not yet due, nothing at all
    expect([0, 2100]).toContain(n(led?.n ?? 0));
    await balanced();
  });

  it("an additional amount is taken back with a new dated line, never deleted; an invoiced one needs a credit note first", async () => {
    const [a] = (await F.candidateAccount(boss, kid)).changes;
    await fails(F.reverseAdditionalAmount(boss, a.id, "TEST mistake"), /credit note/);
    await fails(db.execute(sql`delete from obligation_adjustments where id = ${a.id}`), /./);
    await fails(db.execute(sql`update payments set pay_type = 'ADDITIONAL' where party_id = ${kid}`), /PAYMENT_LOCKED/);
  });
});

describe("taking back an additional amount that is not invoiced", () => {
  it("adds 250, takes it back, the history keeps both lines and the balance returns", async () => {
    const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Take back" }, key: key(), application: { destination: "IT", serviceId: svc }, addition: { amount: "250", reason: "TEST extra course" } });
    const id = r.candidate.id, o = (await F.getObligations(db, sql`v.candidate_id = ${id} and v.party_type = 'CANDIDATE'`))[0];
    expect(n(o.amount)).toBe(2250); expect(n(o.agreedAmount)).toBe(2000);
    const [a] = (await F.candidateAccount(boss, id)).changes;
    await F.reverseAdditionalAmount(boss, a.id, "TEST agreed by mistake");
    await fails(F.reverseAdditionalAmount(boss, a.id, "again"), /already taken back/);
    const acc = await F.candidateAccount(boss, id), sum = acc.summary[0];
    expect([n(sum.original), n(sum.additional), n(sum.agreed), n(sum.balance)]).toEqual([2000, 0, 2000, 2000]);
    expect(acc.changes.map((x) => [x.kind, n(x.delta), !!x.reverses])).toEqual([["ADDITIONAL", 250, false], ["ADDITIONAL", -250, true]]);
  });
  it("an additional amount without a price is refused, and nothing is saved", async () => {
    await fails(registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "No price" }, key: key(), addition: { amount: "50", reason: "x" } }), /price first/);
    expect((await db.select().from(s.candidates).where(eq(s.candidates.lastName, "No price"))).length).toBe(0);
  });
});
