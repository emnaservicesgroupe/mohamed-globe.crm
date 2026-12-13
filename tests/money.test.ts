import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import { add, fmt, milli, parseAmount } from "@/lib/money";
import { saveAgreement, saveBusiness, saveService } from "@/server/business";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { createApplication, createCandidate, moveStage, updateApplication } from "@/server/people";
import * as R from "@/server/reports";
import { account, fails, key, user } from "./helpers";

let boss: Ctx, clerk: Ctx, staff: Ctx, other: Ctx, eur: string, svc: { id: string };
const n = (v: string) => Number(v);
const pay = (c: Ctx, over: Partial<F.PaymentInput>) => F.recordPayment(c, { direction: "IN", partyType: "CANDIDATE", amount: "500", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), idempotencyKey: key(), confirmNow: true, ...over });
const balanced = async () => { for (const r of await R.reconcile()) { expect(n(r.receivable_ledger)).toBe(n(r.receivable_open)); expect(n(r.payable_ledger)).toBe(n(r.payable_open)); expect(n(r.cash_ledger)).toBe(n(r.cash_payments)); } };

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); staff = await user("RECRUITER"); other = await user("RECRUITER"); eur = await account("EUR");
  svc = await saveService(boss, { name: "Italy work contract", countryCode: "IT", kind: "RECRUITMENT", active: true });
});

describe("amounts", () => {
  it("is exact, reads what people type, and refuses what is not money", () => {
    expect(add("0.1", "0.2")).toBe("0.300");
    expect(parseAmount("1 200,50", "EUR")).toBe("1200.500"); expect(parseAmount("1,200.50", "EUR")).toBe("1200.500"); expect(parseAmount("1.200,50", "EUR")).toBe("1200.500");
    expect(parseAmount("1,200", "EUR")).toBe("1200.000"); expect(parseAmount("12.345", "TND")).toBe("12.345"); expect(parseAmount("12.345", "EUR")).toBeNull();
    expect(parseAmount("-5", "EUR")).toBeNull(); expect(parseAmount("abc", "EUR")).toBeNull(); expect(parseAmount("٥٠٠", "EUR")).toBe("500.000");
    expect(fmt("12500", "TND")).toBe("TND 12,500.000"); expect(fmt("-1234.5", "EUR")).toBe("-EUR 1,234.50"); expect(() => milli("1e5")).toThrow();
  });
});

describe("the owner's full scenario", () => {
  let supplier: string, agency: string, employer: string, kid: string, app: string;
  it("sets the commercial terms once and the candidate receives them", async () => {
    supplier = (await saveBusiness(boss, "recruiters", { name: "TEST Supplier" }, undefined, { mode: "PAID", amount: "1000", advance: "300", currency: "EUR" })).id;
    agency = (await saveBusiness(boss, "agencies", { name: "TEST Agency" }, undefined, { mode: "PAID", amount: "2500", currency: "EUR" })).id;
    employer = (await saveBusiness(boss, "employers", { name: "TEST Employer" }, undefined, { mode: "FREE", currency: "EUR" })).id;
    await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: svc.id, mode: "PAID", amount: "2000", currency: "EUR" });
    const k = await createCandidate(boss, { firstName: "Test", lastName: "Scenario", nationality: "TN", recruiterId: supplier, agencyId: agency, sourceType: "RECRUITMENT_COMPANY" });
    kid = k.id;
    app = (await createApplication(boss, kid, { destination: "IT", serviceId: svc.id, employerId: employer, payer: "CANDIDATE" })).id;
    const acc = await F.candidateAccount(boss, kid), by = (t: string) => acc.obligations.find((o) => o.partyType === t);
    expect(n(by("CANDIDATE")!.amount)).toBe(2000);
    expect(n(by("SUPPLIER")!.amount)).toBe(1000); expect(n(by("SUPPLIER")!.advanceDue)).toBe(300);
    expect(by("EMPLOYER")!.payStatus ?? (by("EMPLOYER") as unknown as { pay_status: string }).pay_status).toBe("FREE");
    expect(by("AGENCY")).toBeUndefined(); // the candidate pays, so the agency is not charged for the same service
    expect(acc.missing).toEqual([]);
  });
  it("500 from the candidate leaves 1,500; 300 to the supplier leaves 700", async () => {
    const a = await pay(boss, { partyId: kid, applicationId: app }); expect(a.status).toBe("CONFIRMED"); expect(a.receiptNo).toMatch(/^RCP-\d{4}-\d{5}$/);
    const b = await pay(boss, { direction: "OUT", partyType: "SUPPLIER", partyId: supplier, amount: "300", applicationId: app }); expect(b.receiptNo).toMatch(/^PV-/);
    const acc = await F.candidateAccount(boss, kid), by = (t: string) => acc.obligations.find((o) => o.partyType === t)!;
    expect([n(by("CANDIDATE").settled), n(by("CANDIDATE").balance)]).toEqual([500, 1500]);
    expect([n(by("SUPPLIER").settled), n(by("SUPPLIER").balance)]).toEqual([300, 700]);
    expect(acc.profit).toEqual([{ currency: "EUR", expected: "1000.000", earned: "1000.000", cash: "200.000" }]);
  });
  it("expense, salary, dashboard and monthly profit all agree with the database", async () => {
    const [cat] = await db.select().from(s.expenseCategories).limit(1);
    const e = await F.createExpense(clerk, { categoryId: cat.id, description: "Test rent", amount: "100", currency: "EUR", incurredOn: today(), idempotencyKey: key() });
    await F.decideExpense(boss, e.id, true);
    const ob = (await db.select().from(s.expenses).where(eq(s.expenses.id, e.id)))[0].obligationId!;
    await F.payObligation(boss, ob, { amount: "100", method: "CASH", accountId: eur, paidOn: today(), idempotencyKey: key(), confirmNow: true });
    await db.update(s.users).set({ baseSalary: "600", salaryCurrency: "EUR" }).where(eq(s.users.id, clerk.user.id));
    await pay(boss, { direction: "OUT", partyType: "STAFF", partyId: clerk.user.id, amount: "150" }); // advance before payday
    const run = await F.openPayroll(boss, today().slice(0, 7)); await F.approvePayroll(boss, run.id);
    const [sal] = await F.getObligations(db, sql`v.category = 'SALARY'`); expect([n(sal.amount), n(sal.settled), n(sal.balance)]).toEqual([600, 150, 450]);
    const o = await R.financeOverview(boss), day = o.day.find((x) => x.currency === "EUR")!, pnl = o.pnlMonth.find((x) => x.currency === "EUR")!;
    expect([n(day.received), n(day.paid), n(day.net)]).toEqual([500, 550, -50]);
    expect([n(pnl.revenue), n(pnl.direct), n(pnl.gross), n(pnl.expenses), n(pnl.salaries), n(pnl.net)]).toEqual([2000, 1000, 1000, 100, 600, 300]);
    expect(n(o.open.find((x) => x.party_type === "CANDIDATE")!.due)).toBe(1500); expect(n(o.open.find((x) => x.party_type === "SUPPLIER")!.due)).toBe(700);
    await balanced();
  });
  it("the recruitment company, agency and employer pages show the same numbers", async () => {
    const sup = await F.partyAccount(boss, "SUPPLIER", supplier); expect(n(sup.totals[0].balance)).toBe(700); expect(sup.counts.total).toBe(1); expect(n(sup.profit[0].profit)).toBe(1000);
    const ag = await F.partyAccount(boss, "AGENCY", agency); expect(ag.totals).toEqual([]); expect(ag.counts.total).toBe(1);
    const em = await F.partyAccount(boss, "EMPLOYER", employer); expect(n(em.totals[0].charged)).toBe(0);
    const g = await R.profitBy("recruiter", R.rangeOf("month")); expect(n(g.find((x) => x.id === supplier)!.profit)).toBe(1000);
    const d = await R.profitBy("destination", R.rangeOf("month")); expect(d.find((x) => x.id === "IT")).toMatchObject({ currency: "EUR", income: "2000.000" });
  });
  it("a new price never changes an old application", async () => {
    await saveAgreement(boss, "SUPPLIER", supplier, { title: "New terms" }, { mode: "PAID", amount: "1200", currency: "EUR" });
    expect(n((await F.getObligations(db, sql`v.application_id = ${app} and v.party_type = 'SUPPLIER'`))[0].amount)).toBe(1000);
    const k2 = await createCandidate(boss, { firstName: "Second", recruiterId: supplier }); await createApplication(boss, k2.id, { destination: "IT", serviceId: svc.id });
    expect(n((await F.getObligations(db, sql`v.candidate_id = ${k2.id} and v.party_type = 'SUPPLIER'`))[0].amount)).toBe(1200);
  });
});

describe("who pays", () => {
  it("the agency pays its own price and the candidate owes nothing", async () => {
    const ag = await saveBusiness(boss, "agencies", { name: "TEST Payer Agency" }, undefined, { mode: "PAID", amount: "2500", currency: "EUR" });
    const k = await createCandidate(boss, { firstName: "AgencyPaid", agencyId: ag.id }); const a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id, payer: "AGENCY" });
    const l = await F.getObligations(db, sql`v.application_id = ${a.id}`); expect(l.map((x) => [x.partyType, n(x.amount)])).toEqual([["AGENCY", 2500]]);
    const k2 = await createCandidate(boss, { firstName: "AgencyPaid2", agencyId: ag.id }); await createApplication(boss, k2.id, { destination: "IT", serviceId: svc.id, payer: "AGENCY" });
    const p = await pay(boss, { partyType: "AGENCY", partyId: ag.id, amount: "6000" }); // one transfer for two candidates, 1,000 too much
    const acc = await F.partyAccount(boss, "AGENCY", ag.id); expect(n(acc.totals[0].settled)).toBe(5000); expect(n(acc.totals[0].balance)).toBe(0); expect(n(acc.credit[0].unallocated)).toBe(1000); expect(acc.credit[0].id).toBe(p.id);
    const k3 = await createCandidate(boss, { firstName: "AgencyPaid3", agencyId: ag.id }); const a3 = await createApplication(boss, k3.id, { destination: "IT", serviceId: svc.id, payer: "AGENCY" });
    const [o3] = await F.getObligations(db, sql`v.application_id = ${a3.id}`); await F.allocateCredit(boss, p.id, o3.id, "1000"); expect(n((await F.obligation(db, o3.id)).balance)).toBe(1500);
    await fails(F.allocateCredit(boss, p.id, o3.id, "1"), /larger than the payment|OVER_ALLOCATED/); await balanced();
  });
  it("a divided price must add up exactly", async () => {
    const ag = await saveBusiness(boss, "agencies", { name: "TEST Split Agency" }); const k = await createCandidate(boss, { firstName: "Split", agencyId: ag.id });
    await fails(createApplication(boss, k.id, { destination: "IT", serviceId: svc.id, payer: "SPLIT" }, { split: { candidate: "1500", agency: "600" } }), /add up/);
    const a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id, payer: "SPLIT" }, { split: { candidate: "1500", agency: "500" } });
    expect((await F.getObligations(db, sql`v.application_id = ${a.id} and v.category = 'SERVICE'`)).map((x) => n(x.amount)).sort()).toEqual([1500, 500]);
  });
  it("no price is reported as missing, never as zero or free", async () => {
    const svc2 = await saveService(boss, { name: "Canada visa", countryCode: "CA", kind: "VISA", active: true }); const em = await saveBusiness(boss, "employers", { name: "TEST Unpriced Employer" });
    const k = await createCandidate(boss, { firstName: "NoPrice" }); await createApplication(boss, k.id, { destination: "CA", serviceId: svc2.id, employerId: em.id });
    const acc = await F.candidateAccount(boss, k.id); expect(acc.obligations).toEqual([]); expect(acc.missing.map((m) => m.party)).toEqual(["candidate", "employer"]);
  });
});

describe("staff rules", () => {
  let kid: string, app: string;
  it("staff see the fixed price, record the advance, and it counts only after confirmation", async () => {
    const k = await createCandidate(staff, { firstName: "Staffed" }); kid = k.id;
    await fails(createApplication(staff, kid, { destination: "IT", serviceId: svc.id }, { candidate: { amount: "1", currency: "EUR", reason: "cheap" } }), /Only the manager/);
    app = (await createApplication(staff, kid, { destination: "IT", serviceId: svc.id })).id;
    const p = await pay(staff, { partyId: kid, amount: "200", applicationId: app }); expect(p.status).toBe("PENDING");
    let o = (await F.candidateAccount(staff, kid)).obligations[0]; expect([n(o.settled), n(o.pending), n(o.balance)]).toEqual([0, 200, 2000]);
    await fails(F.confirmPayment(staff, p.id), /permission/); await F.confirmPayment(clerk, p.id); await fails(F.confirmPayment(clerk, p.id), /already handled/);
    o = (await F.candidateAccount(staff, kid)).obligations[0]; expect([n(o.settled), n(o.pending), n(o.balance)]).toEqual([200, 0, 1800]);
  });
  it("staff cannot change prices, see costs, pay out, or touch another employee's file", async () => {
    await fails(F.setPrice(staff, { partyType: "CANDIDATE", serviceId: svc.id, mode: "PAID", amount: "1", currency: "EUR" }), /permission/); await fails(F.setPrice(clerk, { partyType: "CANDIDATE", serviceId: svc.id, mode: "PAID", amount: "1", currency: "EUR" }), /permission/);
    expect((await F.candidateAccount(staff, kid)).costs).toBe(false); expect((await F.candidateAccount(staff, kid)).profit).toEqual([]);
    await fails(pay(staff, { direction: "OUT", partyType: "SUPPLIER", partyId: kid }), /permission/); await fails(pay(other, { partyId: kid }), /Not found/); await fails(F.candidateAccount(other, kid), /Not found/); await fails(R.financeOverview(staff), /permission/);
  });
  it("pressing Save twice, even at the same moment, makes one payment", async () => {
    const k = key(), r = await Promise.all([1, 2, 3, 4].map(() => pay(boss, { partyId: kid, amount: "100", idempotencyKey: k }))); expect(new Set(r.map((x) => x.id)).size).toBe(1);
    expect(n((await F.candidateAccount(boss, kid)).obligations.find((o) => o.partyType === "CANDIDATE")!.settled)).toBe(300);
  });
});

describe("corrections keep history", () => {
  let kid: string, app: string, ob: string, pid: string;
  beforeAll(async () => { kid = (await createCandidate(boss, { firstName: "Correct" })).id; app = (await createApplication(boss, kid, { destination: "IT", serviceId: svc.id })).id; ob = (await F.getObligations(db, sql`v.application_id = ${app}`))[0].id; pid = (await pay(boss, { partyId: kid, amount: "2000" })).id; });
  it("the database itself refuses to edit or delete money", async () => {
    await fails(db.update(s.payments).set({ amount: "1" }).where(eq(s.payments.id, pid)), /PAYMENT_LOCKED/); await fails(db.delete(s.payments).where(eq(s.payments.id, pid)), /NEVER_DELETED/);
    await fails(db.update(s.obligations).set({ agreedAmount: "1" }).where(eq(s.obligations.id, ob)), /AGREED_PRICE_LOCKED/); await fails(db.delete(s.auditLogs), /HISTORY_IS_PERMANENT/); await fails(db.update(s.priceTerms).set({ amount: "9" }), /PRICE_HISTORY_LOCKED/);
  });
  it("refunds are real money and can never exceed what was received", async () => {
    await fails(F.refund(boss, { obligationId: ob, amount: "2001", method: "CASH", accountId: eur, paidOn: today(), reason: "x", idempotencyKey: key() }), /larger than the money received/);
    const r = await F.refund(boss, { obligationId: ob, amount: "500", method: "CASH", accountId: eur, paidOn: today(), reason: "Visa refused", idempotencyKey: key() }); expect(r.receiptNo).toMatch(/^RFD-/);
    const o = await F.obligation(db, ob); expect([n(o.settled), n(o.balance)]).toEqual([1500, 500]); await balanced();
  });
  it("lowering the price shows the overpayment as a credit", async () => {
    await fails(F.adjustObligation(boss, ob, "1400", " "), /reason/); await F.adjustObligation(boss, ob, "1400", "Agreed discount");
    const o = await F.obligation(db, ob) as unknown as { balance: string; pay_status: string; agreedAmount: string }; expect([n(o.balance), o.pay_status, n(o.agreedAmount)]).toEqual([-100, "OVERPAID", 2000]); await balanced();
  });
  it("a reversed payment leaves every total and stays visible", async () => {
    const p = await pay(boss, { partyId: kid, amount: "70", onlyListed: true }); const before = (await R.cashFlow(R.rangeOf("day")))[0].received;
    await F.closePayment(boss, p.id, "REVERSED", "Typed twice"); expect(n(before) - n((await R.cashFlow(R.rangeOf("day")))[0].received)).toBe(70);
    await fails(F.closePayment(boss, p.id, "REVERSED", "again"), /PAYMENT_STATUS|already/); expect((await F.paymentDetail(boss, p.id)).payment.status).toBe("REVERSED");
  });
  it("cancelling an unpaid application ends its amounts; a paid one is left for accounting", async () => {
    const a = await createApplication(boss, (await createCandidate(boss, { firstName: "Cancelled" })).id, { destination: "IT", serviceId: svc.id }); await fails(moveStage(boss, a.id, "CANCELLED"), /reason/); await moveStage(boss, a.id, "CANCELLED", "Changed mind");
    expect((await F.getObligations(db, sql`v.application_id = ${a.id}`)).map((o) => [o.status, n(o.balance)])).toEqual([["CANCELLED", 0]]);
    await moveStage(boss, app, "CANCELLED", "Stopped"); expect((await F.obligation(db, ob)).status).toBe("ACTIVE"); await balanced();
  });
  it("an application with money paid cannot silently change its payer", async () => {
    const k = await createCandidate(boss, { firstName: "Swap" }), a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id }); await pay(boss, { partyId: k.id, amount: "10" });
    const ag = await saveBusiness(boss, "agencies", { name: "TEST Swap Agency" }); await fails(updateApplication(boss, a.id, { payer: "AGENCY", agencyId: ag.id }), /already paid/);
  });
});

describe("invoices", () => {
  it("draft → issue → partial payment → credit note, and the issued one is frozen", async () => {
    const k = await createCandidate(boss, { firstName: "Invoice", lastName: "Customer" }), a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id }), [o] = await F.getObligations(db, sql`v.application_id = ${a.id}`);
    const d = await F.draftInvoice(clerk, [o.id]); expect(d.number).toBeNull(); await fails(F.draftInvoice(clerk, [o.id]), /An invoice uses this amount/);
    const inv = await F.issueInvoice(clerk, d.id); expect(inv.number).toMatch(/^INV-\d{4}-\d{5}$/); await fails(F.issueInvoice(clerk, d.id), /already issued/);
    await fails(db.update(s.invoices).set({ notes: "changed" }).where(eq(s.invoices.id, inv.id)), /INVOICE_LOCKED/); await fails(db.delete(s.invoiceLines).where(eq(s.invoiceLines.invoiceId, inv.id)), /INVOICE_LOCKED/); await fails(F.adjustObligation(boss, o.id, "1", "x"), /An invoice uses/);
    await pay(boss, { partyId: k.id, amount: "500" }); let v = await F.invoiceDetail(boss, inv.id); expect([n(v.total), n(v.received), n(v.balance)]).toEqual([2000, 500, 1500]);
    await F.creditNote(boss, inv.id, o.id, "200", "Goodwill"); v = await F.invoiceDetail(boss, inv.id); expect([n(v.total), n(v.credited), n(v.balance)]).toEqual([2000, 200, 1300]); expect(n((await F.obligation(db, o.id)).balance)).toBe(1300); await balanced();
  });
  it("numbers are unique under pressure", async () => {
    const list = await Promise.all(Array.from({ length: 8 }, async (_, i) => { const k = await createCandidate(boss, { firstName: `Many${i}` }), a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id }), [o] = await F.getObligations(db, sql`v.application_id = ${a.id}`); return F.issueInvoice(clerk, (await F.draftInvoice(clerk, [o.id])).id); }));
    expect(new Set(list.map((x) => x.number)).size).toBe(8);
  });
});

describe("currencies and stages", () => {
  it("never adds two currencies and refuses the wrong cash box", async () => {
    const al = await saveService(boss, { name: "Albania work", countryCode: "AL", kind: "RECRUITMENT", active: true }); await F.setPrice(boss, { partyType: "CANDIDATE", serviceId: al.id, mode: "PAID", amount: "50000", currency: "ALL" });
    const k = await createCandidate(boss, { firstName: "TwoCurrencies" }); await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id }); await createApplication(boss, k.id, { destination: "AL", serviceId: al.id });
    const acc = await F.candidateAccount(boss, k.id); expect(F.byCurrency(acc.obligations).map((x) => [x.currency, n(x.charged)])).toEqual([["ALL", 50000], ["EUR", 2000]]);
    await fails(pay(boss, { partyId: k.id, currency: "ALL" }), /another currency/); const p = await pay(boss, { partyId: k.id, currency: "ALL", accountId: await account("ALL"), amount: "20000" });
    expect((await F.paymentDetail(boss, p.id)).parts.map((x) => n(x.amount))).toEqual([20000]); expect(n(F.byCurrency((await F.candidateAccount(boss, k.id)).obligations)[1].settled)).toBe(0);
  });
  it("a cost tied to a stage is agreed first and due only when the stage is reached", async () => {
    const sup = await saveBusiness(boss, "recruiters", { name: "TEST Stage Supplier" }, undefined, { mode: "PAID", amount: "800", currency: "EUR", accrualStage: "VISA_APPROVED" });
    const k = await createCandidate(boss, { firstName: "Staged", recruiterId: sup.id }), a = await createApplication(boss, k.id, { destination: "IT", serviceId: svc.id }), q = async () => (await F.getObligations(db, sql`v.application_id = ${a.id} and v.party_type = 'SUPPLIER'`))[0];
    expect((await q()).recognisedOn).toBeNull(); await moveStage(boss, a.id, "CONTRACT_SIGNED"); expect((await q()).recognisedOn).toBeNull(); await moveStage(boss, a.id, "VISA_APPROVED"); expect((await q()).recognisedOn).toBe(today()); await balanced();
  });
});
