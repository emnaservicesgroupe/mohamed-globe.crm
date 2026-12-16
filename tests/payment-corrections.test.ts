// The owner's acceptance test: price 1,800 EUR, additional 200, advance 300, installments 200, 300 and 400.
// Then a candidate receipt for the third installment, correcting and voiding a payment, and receipts of an agency and an employer.
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import type { T } from "@/i18n/core";
import { saveBusiness, saveService } from "@/server/business";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { registerCandidate } from "@/server/intake";
import { receiptPdf } from "@/server/pdf";
import * as R from "@/server/reports";
import { runReport } from "@/server/report-engine";
import { account, fails, key, user } from "./helpers";

let boss: Ctx, clerk: Ctx, recruiter: Ctx, eur: string, svc: string, kid = "", ob = "";
const t = ((k: string) => k) as T, n = (v: unknown) => Number(v);
const pay = (c: Ctx, amount: string, payType: F.PayType) => F.recordPayment(c, { direction: "IN", partyType: "CANDIDATE", partyId: kid, idempotencyKey: key(), amount, currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), confirmNow: true, payType });
const summary = async () => { const r = (await F.candidateAccount(boss, kid)).summary.find((x) => x.currency === "EUR")!; return { original: n(r.original), additional: n(r.additional), full: n(r.agreed), paid: n(r.paid), advance: n(r.advance), installments: n(r.installments), balance: n(r.balance) }; };
const balanced = async () => { for (const r of await R.reconcile()) { expect(n(r.receivable_ledger)).toBe(n(r.receivable_open)); expect(n(r.cash_ledger)).toBe(n(r.cash_payments)); } };
let third = "";

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); recruiter = await user("RECRUITER"); eur = await account("EUR");
  svc = (await saveService(boss, { name: "TEST Germany work permit", countryCode: "DE", kind: "RECRUITMENT", active: true })).id;
  await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: svc, mode: "PAID", amount: "1800", currency: "EUR" });
  const r = await registerCandidate(boss, { candidate: { firstName: "TEST", lastName: "Acceptance" }, key: key(), application: { destination: "DE", serviceId: svc } });
  kid = r.candidate.id; ob = (await F.getObligations(db, sql`v.candidate_id = ${kid} and v.party_type = 'CANDIDATE'`))[0].id;
});

describe("1,800 + 200 additional, advance 300, installments 200, 300, 400", () => {
  it("adds up: full 2,000, received 1,200, remaining 800, nothing counted twice", async () => {
    await F.addAdditionalAmount(boss, { obligationId: ob, amount: "200", reason: "TEST extra service", on: today(), idempotencyKey: key() });
    await pay(boss, "300", "ADVANCE"); await pay(boss, "200", "INSTALLMENT"); await pay(boss, "300", "INSTALLMENT");
    third = (await pay(boss, "400", "INSTALLMENT")).id;
    expect(await summary()).toMatchObject({ original: 1800, additional: 200, full: 2000, paid: 1200, advance: 300, installments: 900, balance: 800 });
    await balanced();
  });

  it("the receipt of the third installment shows the account at that moment and nothing of employers or agencies", async () => {
    const d = await F.paymentDetail(boss, third), sofar = d.sofar!;
    expect(d.payment.receiptNo).toMatch(/^RCC-\d{4}-\d{5}$/); // candidate receipts have their own numbers
    expect([sofar.original, sofar.additional, sofar.total, sofar.adv, sofar.inst, sofar.before, sofar.now, sofar.after, sofar.remaining].map(n)).toEqual([1800, 200, 2000, 300, 500, 800, 400, 1200, 800]);
    const pdf = await receiptPdf(boss, third, t); expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-"); expect(pdf.name).toMatch(/^RCC-/);
  });

  it("correcting the 300 installment to 350: the old one is reversed, the new one replaces it, balances follow", async () => {
    const [old] = await db.select().from(s.payments).where(sql`${s.payments.partyId} = ${kid} and ${s.payments.amount} = 300 and ${s.payments.payType} = 'INSTALLMENT'`);
    await fails(F.correctPayment(recruiter, old.id, { amount: "350", paidOn: today(), method: "BANK_TRANSFER", accountId: eur, bankRef: "TEST-REF", reason: "Wrong amount", idempotencyKey: key() }), /permission|not allowed|Not found/i);
    const k = key(), fixed = await F.correctPayment(boss, old.id, { amount: "350", paidOn: today(), method: "BANK_TRANSFER", accountId: eur, bankRef: "TEST-REF", reason: "Wrong amount", idempotencyKey: k });
    const again = await F.correctPayment(boss, old.id, { amount: "350", paidOn: today(), method: "BANK_TRANSFER", accountId: eur, bankRef: "TEST-REF", reason: "Wrong amount", idempotencyKey: k });
    expect(again.id).toBe(fixed.id); // a double click makes one correction
    const [was] = await db.select().from(s.payments).where(eq(s.payments.id, old.id));
    expect(was.status).toBe("REVERSED"); expect(was.closeReason).toContain("Wrong amount");
    expect(fixed.status).toBe("CONFIRMED"); expect(n(fixed.amount)).toBe(350); expect(fixed.method).toBe("BANK_TRANSFER"); expect(fixed.payType).toBe("INSTALLMENT");
    const [now] = await db.select().from(s.payments).where(eq(s.payments.id, fixed.id)); expect(now.replaces).toBe(old.id);
    expect(await summary()).toMatchObject({ full: 2000, paid: 1250, installments: 950, balance: 750 });
    const locked = await db.update(s.payments).set({ replaces: null }).where(eq(s.payments.id, fixed.id)).then(() => "", (e) => String((e as { cause?: Error }).cause?.message ?? e));
    expect(locked).toMatch(/PAYMENT_LOCKED/); // the link to the corrected payment never changes
    await balanced();
  });

  it("voiding a payment keeps it in the history and gives the money back to the balance", async () => {
    await F.closePayment(boss, third, "REVERSED", "TEST entered twice");
    expect(await summary()).toMatchObject({ paid: 850, balance: 1150 });
    const [p] = await db.select().from(s.payments).where(eq(s.payments.id, third)); expect(p.status).toBe("REVERSED"); expect(p.receiptNo).toMatch(/^RCC-/);
    const log = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, third)); expect(log.map((x) => x.action)).toContain("PAYMENT_REVERSED");
    await balanced();
  });

  it("reports count each payment once and can show candidate income apart", async () => {
    const r = await runReport(boss, "money-in", { partyType: "CANDIDATE", status: "CONFIRMED", period: "today", group: "currency" }, t, "en");
    const mine = r.rows.filter((x) => String(x[r.cols.findIndex((c) => c.h === "Received from")] ?? "").includes("Acceptance"));
    expect(mine.length).toBe(3); // 300, 200 and 350; the voided 400 and the reversed 300 are not counted
  });
});

describe("agency and employer receipts are their own documents", () => {
  it("an agency receipt and an employer receipt get their own numbers and never show the candidate's account", async () => {
    const ag = await saveBusiness(boss, "agencies", { name: "TEST Agency receipts" }), em = await saveBusiness(boss, "employers", { name: "TEST Employer receipts" });
    if (ag) { const p = await F.recordPayment(boss, { direction: "IN", partyType: "AGENCY", partyId: ag.id, idempotencyKey: key(), amount: "50", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), confirmNow: true }); expect(p.receiptNo).toMatch(/^RCA-/); expect((await F.paymentDetail(boss, p.id)).sofar).toBeNull(); }
    if (em) { const p = await F.recordPayment(boss, { direction: "IN", partyType: "EMPLOYER", partyId: em.id, idempotencyKey: key(), amount: "60", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), confirmNow: true }); expect(p.receiptNo).toMatch(/^RCE-/); expect((await F.paymentDetail(boss, p.id)).sofar).toBeNull(); }
    expect(ag || em).toBeTruthy();
  });
});
