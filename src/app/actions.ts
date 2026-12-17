"use server";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { db, s } from "@/db";
import { ALL_PERMISSIONS, ROLES, type Permission, type Role } from "@/lib/perms";
import { parseAmount, type Currency } from "@/lib/money";
import * as A from "@/server/auth";
import * as B from "@/server/business";
import { AI_DEFAULT, aiSettings, chat, testAi, type AiSettings, type ChatMsg } from "@/server/ai";
import { AppError, audit, checkPasswordRules, COMPANY_DEFAULT, need, notFound, randomToken, saveSetting, sha256, today, type Ctx } from "@/server/core";
import * as Files from "@/server/files";
import * as I from "@/server/intake";
import * as IF from "@/server/iform";
import * as F from "@/server/finance";
import * as M from "@/server/mail";
import * as P from "@/server/people";
import * as S from "@/server/sharing";
import * as R from "@/server/requests";
import * as RE from "@/server/report-engine";
import { requireUser } from "@/server/auth";
import { decideAction } from "@/server/tools";
import { finish, open, signed, Form as FormReader, type Form, type Result } from "./form";

/* ================= sign-in and own account ================= */
export const loginAction = open(async (f) => { const r = await A.login(f.s("email"), f.s("password")); return { go: r === "mfa" ? "/login?step=code" : "/" }; });
export const codeAction = open(async (f) => { await A.loginCode(f.s("code")); return { go: "/" }; });
export const logoutAction = open(async () => { await A.logout(); return { go: "/login" }; });
export const changePasswordAction = signed(async (c, f) => { if (f.s("next") !== f.s("again")) throw new AppError("The two new passwords are different"); await A.changePassword(c, f.s("current"), f.s("next")); return { ok: "Password changed", go: c.user.mustChangePassword ? "/" : undefined }; }, true);
export const localeAction = open(async (f) => {
  const l = z.enum(["en", "ar", "fr", "sq"]).parse(f.s("locale"));
  (await cookies()).set("gb_lang", l, { path: "/", maxAge: 31536000, sameSite: "lax" });
  const c = await A.currentCtx(); if (c) await db.update(s.users).set({ locale: l }).where(eq(s.users.id, c.user.id));
  return {};
});
export async function startTotpAction(): Promise<{ secret: string; qr: string } | { error: string }> {
  const c = await A.requireUser(); let out: { secret: string; qr: string } | null = null;
  const r = await finish(async () => { const x = await A.startTotp(c), QR = await import("qrcode"); out = { secret: x.secret, qr: await QR.toDataURL(x.uri, { margin: 1, width: 200 }) }; });
  return out ?? { error: r?.error ?? "" };
}
export const finishTotpAction = signed(async (c, f) => { await A.finishTotp(c, f.s("code")); return { ok: "Two-step sign-in is on" }; });
export const stopTotpAction = signed(async (c, f) => { await A.stopTotp(c, f.s("password")); return { ok: "Two-step sign-in is off" }; });
export const readNotificationsAction = signed(async (c) => { await db.update(s.notifications).set({ readAt: new Date() }).where(and(eq(s.notifications.userId, c.user.id), isNull(s.notifications.readAt))); return {}; });

/* ================= candidates ================= */
const candidateFrom = (f: Form) => ({
  ...f.pick("firstName", "secondName", "lastName", "dateOfBirth", "placeOfBirth", "fatherName", "motherName", "gender", "nationality", "residenceCountry", "city", "address", "phone", "whatsapp", "email", "maritalStatus", "children", "passportNo", "passportNationality", "passportIssuedOn", "passportExpiresOn", "passportIssuingCountry", "mainProfessionId", "yearsExperience", "experience", "education", "certificates", "availability", "availableFrom", "preferredPosition", "preferredDestination", "recruiterId", "agencyId", "departmentId", "assignedTo", "displayName", "notes", "expectedSalaryCurrency"),
  firstName: f.s("firstName"), expectedSalary: f.amount("expectedSalary", f.cur("expectedSalaryCurrency"), true), passportVerified: f.b("passportVerified"), shareConsent: f.b("shareConsent"), emailConsent: f.b("emailConsent"), sourceType: f.s("sourceType") || "DIRECT", preferredLocale: f.s("preferredLocale") || "en",
  skills: f.csv("skills"), languages: f.list("lang").map((code) => ({ code, level: f.s(`level_${code}`) || "GOOD" })),
});
export const candidateAction = signed(async (c, f) => {
  const id = f.s("id"), professions = f.list("professions");
  if (id) { await P.updateCandidate(c, id, candidateFrom(f), { version: Number(f.s("version")), professions }); return { go: c.staff ? `/candidates/${id}` : `/portal/candidates/${id}` }; }
  if (c.staff && (f.s("destination") || f.b("received"))) {
    const cur = f.s("plan_amount") ? f.cur("plan_currency") : undefined, currency = f.b("received") ? await accountCurrency(f.s("accountId")) : undefined;
    const r = await I.registerCandidate(c, {
      candidate: candidateFrom(f), allowSimilar: f.b("allowSimilar"), professions, key: f.s("idempotencyKey"),
      application: f.s("destination") ? { destination: f.s("destination"), serviceId: f.n("serviceId"), special: cur ? { amount: f.amount("plan_amount", cur), currency: cur, reason: f.s("planReason"), advance: f.amount("plan_advance", cur, true) || null } : undefined } : null,
      addition: f.s("add_amount") ? { amount: f.amount("add_amount", f.cur("add_currency")), reason: f.s("add_reason") } : null,
      payment: currency ? { ...payFields(f, currency), currency, isAdvance: f.b("isAdvance") } : null,
    });
    return { go: `/candidates/${r.candidate.id}?tab=money` };
  }
  const k = await P.createCandidate(c, candidateFrom(f), { allowSimilar: f.b("allowSimilar"), professions, draft: c.staff ? undefined : "AGENCY" });
  if (!c.staff) { if (f.s("destination")) await P.createApplication(c, k.id, { destination: f.s("destination"), serviceId: f.n("serviceId") }); return { go: `/portal/candidates/${k.id}` }; }
  return { go: `/candidates/${k.id}?tab=documents` };
});
export const candidateStatusAction = signed(async (c, f) => { await P.setCandidateStatus(c, f.s("id"), f.s("to") as "ACTIVE", f.s("reason")); return {}; });
export const applicationAction = signed(async (c, f) => {
  const raw = { destination: f.s("destination"), ...f.pick("serviceId", "jobId", "employerId", "agencyId", "recruiterId", "professionId", "assignedTo"), payer: f.s("payer") || "CANDIDATE", idempotencyKey: f.s("idempotencyKey") };
  const cur = f.cur("planCurrency"), plan: F.MoneyPlan = {};
  for (const k of ["candidate", "agency", "supplier"] as const) { const amount = f.amount(`plan_${k}`, f.cur(`plan_${k}_cur`), true); if (amount) plan[k] = { amount, currency: f.cur(`plan_${k}_cur`), reason: f.s("planReason") }; }
  if (raw.payer === "SPLIT" && f.s("split_candidate")) plan.split = { candidate: f.amount("split_candidate", cur), agency: f.amount("split_agency", cur) };
  if (f.s("id")) await P.updateApplication(c, f.s("id"), raw, plan); else await P.createApplication(c, f.s("candidateId"), raw, plan);
  return c.staff ? { go: `/candidates/${f.s("candidateId")}?tab=applications` } : {};
});
export const stageAction = signed(async (c, f) => { await P.moveStage(c, f.s("id"), f.s("to"), f.n("reason"), undefined, f.s("seen") || undefined); return {}; });
export const interviewAction = signed(async (c, f) => { await P.saveInterview(c, f.s("applicationId"), { startsAt: f.when("startsAt"), mode: f.s("mode"), location: f.n("location"), status: f.s("status"), note: f.n("note") }, f.s("id") || undefined); return {}; });
export const procedureAction = signed(async (c, f) => { await P.saveProcedure(c, f.s("applicationId"), { kind: f.s("kind"), status: f.s("status"), ...f.pick("reference", "happensOn", "expiresOn", "note") }, f.s("id") || undefined); return {}; });
/** The I-Form answers the profile does not hold. Visa and child rows come as repeated fields, in order. */
export const iformAction = signed(async (c, f) => {
  const [vc, vi, ve, kl, kf, kb, kg] = ["visaCountry", "visaIssued", "visaExpires", "kidLast", "kidFirst", "kidBirth", "kidGender"].map((x) => f.all(x));
  await IF.saveIForm(c, f.s("candidateId"), {
    ...f.pick("previousStays", "albaniaEntries", "hadVisas", "visaRefused", "refusalNote", "childrenInCare", "underageChildren", "spouseFirstName", "spouseLastName", "spouseBirthDate", "spouseBirthPlace"),
    visas: vc.map((country, i) => ({ country, issuedOn: vi[i], expiresOn: ve[i] })),
    kids: kl.map((lastName, i) => ({ lastName, firstName: kf[i], birthDate: kb[i], gender: kg[i] })),
  }, Number(f.s("version") || 0));
  return { ok: "Saved" };
});
export const reviewDocAction = signed(async (c, f) => { await Files.reviewDocument(c, f.s("id"), f.s("to") as "APPROVED", f.s("reason")); return {}; });
export const removeDocAction = signed(async (c, f) => { await Files.removeDocument(c, f.s("id"), f.s("reason")); return {}; });

/* ================= companies, jobs, tasks ================= */
const priceFrom = (f: Form) => ({ serviceId: f.n("serviceId"), mode: f.s("mode") as "PAID" | "FREE", currency: f.cur(), amount: f.s("mode") === "FREE" ? null : f.amount("amount", f.cur()), advance: f.amount("advance", f.cur(), true), accrualStage: f.n("accrualStage"), effectiveFrom: f.n("effectiveFrom"), note: f.n("note") });
export const businessAction = signed(async (c, f) => { const kind = z.enum(["employers", "agencies", "recruiters"]).parse(f.s("kind")); const b = await B.saveBusiness(c, kind, { name: f.s("name"), ...f.pick("countryCode", "city", "address", "website", "contactPerson", "email", "phone", "whatsapp", "notes", "followUpOn", "assignedTo", "industry", "professionsSupplied"), status: f.s("status") || "ACTIVE" }, f.s("id") || undefined); return { go: `/partners/${kind}/${b.id}` }; });
export const agreementAction = signed(async (c, f) => { await B.saveAgreement(c, f.s("partyType") as F.Party, f.s("partyId"), { title: f.s("title"), ...f.pick("expectedCandidates", "startsOn", "endsOn", "notes") }, f.s("mode") ? priceFrom(f) : undefined); return {}; });
export const priceAction = signed(async (c, f) => { await F.setPrice(c, { ...priceFrom(f), partyType: f.s("partyType") as F.Party, partyId: f.n("partyId") }); return {}; });
export const endPriceAction = signed(async (c, f) => { await F.endPrice(c, f.s("id")); return {}; });
export const serviceAction = signed(async (c, f) => { await B.saveService(c, { name: f.s("name"), countryCode: f.s("countryCode"), departmentId: f.n("departmentId"), kind: f.s("kind"), active: !f.s("id") || f.b("active") }, f.s("id") || undefined); return {}; });
const jobFrom = (f: Form) => ({ employerId: f.s("employerId"), title: f.s("title"), ...f.pick("professionId", "location", "gender", "workingHours", "overtime", "minExperience", "qualifications", "contractMonths", "startDate", "deadline", "description", "assignedTo", "salaryCurrency"), workers: f.s("workers") || 1, destination: f.s("destination"), nationalities: f.list("nationalities"), languages: f.list("languages"), salary: f.amount("salary", f.cur("salaryCurrency"), true), accommodation: f.b("accommodation"), meals: f.b("meals"), transport: f.b("transport"), status: f.s("status") || "OPEN" });
export const jobAction = signed(async (c, f) => { if (!c.staff) { await B.requestJob(c, jobFrom(f)); return { go: "/portal?tab=jobs" }; } const j = await B.saveJob(c, jobFrom(f), f.s("id") || undefined); return { go: `/jobs/${j.id}` }; });
export const taskAction = signed(async (c, f) => { await B.saveTask(c, { title: f.s("title"), detail: f.n("detail"), dueAt: f.when("dueAt"), kind: f.s("kind") || "TASK", priority: f.s("priority") || "NORMAL", ...f.pick("assignedTo", "candidateId", "employerId") }); return {}; });
export const closeTaskAction = signed(async (c, f) => { await B.closeTask(c, f.s("id"), f.s("to") as "DONE"); return {}; });

/* ================= employer links ================= */
const base = () => (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
async function mailLink(c: Ctx, id: string) {
  const d = await S.linkDetail(c, id), token = await S.linkToken(c, id);
  if (!d.l.contactEmail) throw new AppError("There is no e-mail address for this employer contact");
  const r = await M.sendMail({ to: d.l.contactEmail, subject: d.l.title, body: `${d.l.contactName ? `Dear ${d.l.contactName},` : "Hello,"}\n\n${d.l.message || "Please review the candidates we selected for you."}\n\n${base()}/r/${token}\n\nThis private link works until ${d.l.expiresAt.toISOString().slice(0, 10)}. Please do not forward it.\n\nGlobe Bridge Solutions` });
  await db.insert(s.communications).values({ channel: "EMAIL", direction: "OUT", employerId: d.l.employerId, toAddress: d.l.contactEmail, subject: d.l.title, body: "Private candidate link", status: r.status, error: r.error, createdBy: c.user.id, sentAt: r.status === "SENT" ? new Date() : null });
  if (r.status === "FAILED") throw new AppError("The e-mail was not sent: {error}", 400, { error: r.error ?? "" });
  if (r.status === "SENT") await S.logShare(id, "EMAILED", undefined, d.l.contactEmail);
  return r;
}
const mailMessage = (r: M.SendResult) => (r.status === "SENT" ? "The e-mail was sent" : "Test mode: the e-mail was saved on this computer, not really sent");
export const shareAction = signed(async (c, f) => { const r = await S.createShareLink(c, { title: f.s("title"), employerId: f.s("employerId"), ...f.pick("contactName", "contactEmail", "jobId", "destination", "professionId", "message", "password"), requireOtp: f.b("requireOtp"), allowDownload: f.b("allowDownload"), days: f.s("days") || 14, candidateIds: f.list("candidateIds") }); return { go: `/sharing/${r.link.id}` }; });
export const revokeLinkAction = signed(async (c, f) => { await S.revokeLink(c, f.s("id")); return {}; });
export const mailLinkAction = signed(async (c, f) => ({ ok: mailMessage(await mailLink(c, f.s("id"))) }));
export const handleReviewAction = signed(async (c, f) => { await S.handleReview(c, f.s("id")); return {}; });
const shareCookie = async (token: string) => (await cookies()).get(`gb_share_${sha256(token).slice(0, 12)}`)?.value;
export const openGateAction = open(async (f) => {
  const token = f.s("token"), r = await S.openGate(token, f.n("password"), await A.requestIp());
  (await cookies()).set(`gb_share_${sha256(token).slice(0, 12)}`, r.cookie, { httpOnly: true, sameSite: "lax", secure: base().startsWith("https://"), path: "/", maxAge: 12 * 3600 });
  if (r.otp) { const m = await M.sendMail({ to: r.email!, subject: "Your code for Globe Bridge Solutions", body: `Your code is ${r.otp}\n\nIt works for 15 minutes.` }); if (m.status === "FAILED" || m.error === "E-mail is switched off") throw new AppError("The code could not be sent. Please contact Globe Bridge Solutions"); }
  return {};
});
export const otpAction = open(async (f) => { await S.checkOtp(f.s("token"), (await shareCookie(f.s("token"))) ?? "", f.s("code")); return {}; });
export const decisionAction = open(async (f) => { const g = await S.gate(f.s("token"), await shareCookie(f.s("token"))); if (!g.ok) throw notFound(); await S.submitDecision(g.link, { candidateId: f.s("candidateId"), decision: f.s("decision"), comment: f.n("comment"), reviewerName: f.s("reviewerName") }); return { ok: "Thank you. Your answer was saved" }; });
export const unsubscribeAction = open(async (f) => { await M.unsubscribe(f.s("token")); return { ok: "You will not receive these e-mails any more" }; });

/* ================= money ================= */
const payFields = (f: Form, cur: Currency) => ({ amount: f.amount("amount", cur), method: f.s("method") as F.PaymentInput["method"], accountId: f.s("accountId"), paidOn: f.s("paidOn") || today(), bankRef: f.n("bankRef"), note: f.n("note"), collectedBy: f.n("collectedBy"), idempotencyKey: f.s("idempotencyKey"), confirmNow: f.b("confirmNow"), payType: payType(f) });
/** The kind of payment the person chose; the older "this is the advance" box still works. */
const payType = (f: Form): F.PayType | null => { const v = f.s("payType"); return (F.PAY_TYPES as readonly string[]).includes(v) ? (v as F.PayType) : f.b("isAdvance") ? "ADVANCE" : null; };
async function accountCurrency(id: string) { const [a] = z.uuid().safeParse(id).success ? await db.select().from(s.accounts).where(eq(s.accounts.id, id)) : []; if (!a) throw new AppError("Choose the cash box or bank account"); return a.currency; }
export const paymentAction = signed(async (c, f) => {
  const currency = await accountCurrency(f.s("accountId"));
  const p = await F.recordPayment(c, { ...payFields(f, currency), currency, direction: f.s("direction") === "OUT" ? "OUT" : "IN", partyType: f.s("partyType") as F.Party, partyId: f.n("partyId"), partyLabel: f.n("partyLabel"), obligationIds: f.list("obligationIds"), applicationId: f.n("applicationId"), onlyListed: f.b("onlyListed"), forCandidateId: f.n("forCandidateId"), isAdvance: f.b("isAdvance") });
  return p.status === "CONFIRMED" ? { ok: "Payment {number} saved and confirmed", vars: { number: p.number } } : { ok: "Payment {number} saved. It waits for confirmation", vars: { number: p.number } };
});
export const payObligationAction = signed(async (c, f) => { await F.payObligation(c, f.s("id"), payFields(f, await accountCurrency(f.s("accountId")))); return {}; });
export const confirmPaymentAction = signed(async (c, f) => { await F.confirmPayment(c, f.s("id")); return {}; });
/** A wrong amount, date, method or reference: the old payment is reversed and the right one entered in one step; both stay in the history. */
export const correctPaymentAction = signed(async (c, f) => { const cur = await accountCurrency(f.s("accountId")); const n = await F.correctPayment(c, f.s("id"), { amount: f.amount("amount", cur), method: f.s("method") as F.PaymentInput["method"], accountId: f.s("accountId"), paidOn: f.s("paidOn") || today(), bankRef: f.n("bankRef"), note: f.n("note"), payType: payType(f), reason: f.s("reason"), idempotencyKey: f.s("idempotencyKey") }); return { ok: n.receiptNo ?? n.number, go: f.b("stay") ? undefined : `/finance/payments/${n.id}` }; });
export const closePaymentAction = signed(async (c, f) => { await F.closePayment(c, f.s("id"), f.s("to") as "REJECTED", f.s("reason")); return {}; });
export const refundAction = signed(async (c, f) => { const cur = await accountCurrency(f.s("accountId")); await F.refund(c, { obligationId: f.s("obligationId"), amount: f.amount("amount", cur), method: f.s("method") as "CASH", accountId: f.s("accountId"), paidOn: f.s("paidOn") || today(), bankRef: f.s("bankRef"), reason: f.s("reason"), idempotencyKey: f.s("idempotencyKey"), payer: f.n("payer") }); return {}; });
export const returnAdvanceAction = signed(async (c, f) => { const cur = await accountCurrency(f.s("accountId")); await F.returnAdvance(c, { paymentId: f.s("paymentId"), amount: f.amount("amount", cur), method: f.s("method") as "CASH", accountId: f.s("accountId"), paidOn: f.s("paidOn") || today(), bankRef: f.n("bankRef"), reason: f.s("reason"), idempotencyKey: f.s("idempotencyKey") }); return {}; });
export const planAction = signed(async (c, f) => {
  const cur = f.cur(), days = f.all("partOn"), parts = f.all("partAmount");
  if (!f.b("remove") && !days.length) throw new AppError("Divide the amount first: choose the number of installments and the first date");
  await F.savePlan(c, f.s("id"), f.b("remove") ? [] : days.map((dueOn, i) => { const amount = parseAmount(parts[i], cur); if (!amount) throw new AppError("Every installment must be above zero"); return { dueOn, amount }; }));
  return {};
});
export const creditAction = signed(async (c, f) => { await F.allocateCredit(c, f.s("paymentId"), f.s("obligationId"), f.amount("amount", f.cur())); return {}; });
export const saveReportAction = signed(async (c, f) => {
  let params: Record<string, string> = {};
  try { const v = JSON.parse(f.s("params") || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) params = Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string")) as Record<string, string>; } catch { throw new AppError("Please reload the page and try again"); }
  const r = await RE.saveReport(c, { name: f.s("name"), module: f.s("module"), params, shared: f.b("shared") });
  return { ok: "The report was saved", go: `/reports/run?${new URLSearchParams({ ...r.params, m: r.module, saved: r.id })}` };
});
export const removeReportAction = signed(async (c, f) => { await RE.removeReport(c, f.s("id")); return { ok: "The saved report was removed" }; });
export const additionalAmountAction = signed(async (c, f) => {
  const [o] = await db.select({ currency: s.obligations.currency }).from(s.obligations).where(eq(s.obligations.id, z.uuid().safeParse(f.s("obligationId")).success ? f.s("obligationId") : "00000000-0000-0000-0000-000000000000"));
  if (!o) throw new AppError("Choose the agreement");
  await F.addAdditionalAmount(c, { obligationId: f.s("obligationId"), amount: f.amount("amount", o.currency), reason: f.s("reason"), on: f.n("on"), idempotencyKey: f.s("idempotencyKey") });
  return { ok: "The additional amount was added" };
});
export const reverseAdditionalAction = signed(async (c, f) => { await F.reverseAdditionalAmount(c, f.s("id"), f.s("reason")); return { ok: "The additional amount was taken back" }; });
export const adjustAction = signed(async (c, f) => { await F.adjustObligation(c, f.s("id"), f.amount("amount", f.cur()), f.s("reason")); return {}; });
export const cancelObligationAction = signed(async (c, f) => { await F.cancelObligation(c, f.s("id"), f.s("reason")); return {}; });
export const draftInvoiceAction = signed(async (c, f) => { const i = await F.draftInvoice(c, f.list("obligationIds"), { dueDate: f.n("dueDate") }); return { go: `/finance/invoices/${i.id}` }; });
export const advanceInvoiceAction = signed(async (c, f) => { const o = await F.obligation(db, f.s("obligationId")), i = await F.draftAdvanceInvoice(c, o.id, f.amount("amount", o.currency), { dueDate: f.n("dueDate") }); return { go: `/finance/invoices/${i.id}` }; });
export const updateInvoiceAction = signed(async (c, f) => { await F.updateDraft(c, f.s("id"), { dueDate: f.n("dueDate"), notes: f.n("notes"), lines: f.list("line").map((id) => ({ id, description: f.s(`d_${id}`) })) }); return {}; });
export const issueInvoiceAction = signed(async (c, f) => { await F.issueInvoice(c, f.s("id")); return {}; });
export const cancelInvoiceAction = signed(async (c, f) => { await F.cancelInvoice(c, f.s("id"), f.s("reason")); return {}; });
export const creditNoteAction = signed(async (c, f) => { const n = await F.creditNote(c, f.s("invoiceId"), f.s("obligationId"), f.amount("amount", f.cur()), f.s("reason")); return { go: `/finance/invoices/${n.id}` }; });
export const expenseAction = signed(async (c, f) => { await F.createExpense(c, { categoryId: f.s("categoryId"), description: f.s("description"), vendor: f.n("vendor"), currency: f.cur(), amount: f.amount("amount", f.cur()), incurredOn: f.s("incurredOn") || today(), candidateId: f.n("candidateId"), recruiterId: f.n("recruiterId"), idempotencyKey: f.s("idempotencyKey") }); return { ok: "Expense saved. It waits for approval" }; });
export const decideExpenseAction = signed(async (c, f) => { await F.decideExpense(c, f.s("id"), f.s("to") === "yes", f.s("reason")); return {}; });
export const incomeAction = signed(async (c, f) => { const cur = await accountCurrency(f.s("accountId")); await F.otherIncome(c, { description: f.s("description"), payer: f.s("payer"), currency: cur, amount: f.amount("amount", cur), method: f.s("method") as "CASH", accountId: f.s("accountId"), paidOn: f.s("paidOn") || today(), bankRef: f.n("bankRef"), idempotencyKey: f.s("idempotencyKey") }); return {}; });
export const openPayrollAction = signed(async (c, f) => { const r = await F.openPayroll(c, f.s("month")); return { go: `/finance/payroll?month=${r.month}` }; });
export const payrollItemAction = signed(async (c, f) => { const cur = f.cur(); await F.savePayrollItem(c, f.s("id"), { base: f.amount("base", cur), commission: f.amount("commission", cur, true) ?? "0", bonus: f.amount("bonus", cur, true) ?? "0", deduction: f.amount("deduction", cur, true) ?? "0", deductionReason: f.n("deductionReason") }); return {}; });
export const approvePayrollAction = signed(async (c, f) => { await F.approvePayroll(c, f.s("id")); return {}; });
export const rateAction = signed(async (c, f) => {
  need(c, "finance.confirm");
  const i = P.parse(z.object({ base: z.enum(["EUR", "ALL", "TND", "USD", "CAD"]), quote: z.enum(["EUR", "ALL", "TND", "USD", "CAD"]), rate: z.string().regex(/^\d{1,9}([.,]\d{1,8})?$/, "Enter a rate above zero"), onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), source: z.string().min(2, "Write where the rate comes from") }), { base: f.s("base"), quote: f.s("quote"), rate: f.s("rate"), onDate: f.s("onDate"), source: f.s("source") });
  if (i.base === i.quote || !Number(i.rate.replace(",", "."))) throw new AppError("Enter a rate above zero");
  const [r] = await db.insert(s.exchangeRates).values({ ...i, rate: i.rate.replace(",", "."), createdBy: c.user.id }).onConflictDoNothing().returning();
  if (!r) throw new AppError("There is already a rate for this day. Old rates are never changed");
  await audit(db, c, { action: "RATE_ADDED", entity: "rate", entityId: r.id, summary: `1 ${r.base} = ${r.rate} ${r.quote} (${r.onDate})` });
  return {};
});

/* ================= communication ================= */
export const contactAction = signed(async (c, f) => { const m = await M.contact(c, { channel: f.s("channel"), direction: f.s("channel") === "NOTE" ? "INTERNAL" : f.s("direction") || "OUT", subject: f.n("subject"), body: f.n("body"), ...f.pick("candidateId", "employerId", "agencyId", "recruiterId"), send: f.b("send") }); if (m.status === "FAILED") throw new AppError("The e-mail was not sent: {error}", 400, { error: m.error ?? "" }); return { ok: f.b("send") ? mailMessage({ status: m.status as "SENT", error: m.error }) : "Saved" }; });
export const campaignAction = signed(async (c, f) => {
  const content: Record<string, { subject: string; body: string }> = {};
  for (const l of ["en", "ar", "fr", "sq"]) if (f.s(`subject_${l}`) || f.s(`body_${l}`)) content[l] = { subject: f.s(`subject_${l}`), body: f.s(`body_${l}`) };
  const filter = Object.fromEntries(["nationality", "destination", "professionId", "stage", "agencyId", "recruiterId", "staffId"].map((k) => [k, f.s(k)]).filter(([, v]) => v));
  const r = await M.saveCampaign(c, { name: f.s("name"), content, filter }, f.s("id") || undefined);
  return { go: `/messages/${r.id}` };
});
export const testCampaignAction = signed(async (c, f) => { const r = await M.testCampaign(c, f.s("id"), f.s("to")); return { ok: r.status === "SENT" ? "The test e-mail was sent" : "Test mode: the e-mail was saved on this computer, not really sent" }; });
export const confirmCampaignAction = signed(async (c, f) => { if (f.s("typed") !== f.s("count")) throw new AppError("Type the number of people to confirm"); await M.confirmCampaign(c, f.s("id"), Number(f.s("count"))); void M.runCampaign(f.s("id")).catch((e) => console.error("[campaign]", (e as Error).message)); return {}; });
export const resumeCampaignAction = signed(async (c, f) => { need(c, "campaigns.manage"); void M.runCampaign(f.s("id")).catch((e) => console.error("[campaign]", (e as Error).message)); return {}; });

/* ================= staff ================= */
const perms = (f: Form, k: string) => f.list(k).filter((p) => ALL_PERMISSIONS.includes(p as Permission));
export const userAction = signed(async (c, f) => { const u = await A.saveUser(c, { name: f.s("name"), email: f.s("email"), ...f.pick("phone", "agencyId", "employerId", "candidateId", "salaryCurrency"), role: z.enum(ROLES).parse(f.s("role")), locale: f.s("locale") || "en", baseSalary: f.amount("baseSalary", f.cur("salaryCurrency"), true), permsExtra: perms(f, "permsExtra"), permsDenied: perms(f, "permsDenied") }, f.s("id") || undefined, f.s("password")); return { go: `/staff/${u.id}` }; });
export const userStatusAction = signed(async (c, f) => { await A.setUserStatus(c, f.s("id"), f.s("to") as "ACTIVE"); return {}; });
export const resetPasswordAction = signed(async (c, f) => { checkPasswordRules(f.s("password")); await A.resetPassword(c, f.s("id"), f.s("password")); return { ok: "New password saved. Give it to the person yourself" }; });
export const rolePermissionsAction = signed(async (c, f) => { await A.saveRolePermissions(c, f.s("role") as Role, perms(f, "perm") as Permission[]); return {}; });
export const attendanceAction = signed(async (c) => {
  if (!c.staff) throw notFound();
  const day = today(), [r] = await db.select().from(s.attendance).where(and(eq(s.attendance.userId, c.user.id), eq(s.attendance.day, day)));
  if (!r) await db.insert(s.attendance).values({ userId: c.user.id, day, inAt: new Date() }).onConflictDoNothing();
  else if (!r.outAt) await db.update(s.attendance).set({ outAt: new Date() }).where(eq(s.attendance.id, r.id));
  else throw new AppError("Today's attendance is already complete");
  await audit(db, c, { action: r ? "CHECKED_OUT" : "CHECKED_IN", entity: "attendance", entityId: c.user.id });
  return {};
});

/* ================= settings ================= */
export const companyAction = signed(async (c, f) => { const v = Object.fromEntries(Object.keys(COMPANY_DEFAULT).map((k) => [k, f.s(k)])); if (!v.name) throw new AppError("Enter the company name"); if (v.taxRate && !/^\d{1,2}(\.\d{1,2})?$/.test(v.taxRate)) throw new AppError("The tax rate is a number such as 20"); await saveSetting(c, "company", v); return {}; });
export const mailSettingsAction = signed(async (c, f) => { const mode = z.enum(["OFF", "OUTBOX", "SMTP"]).parse(f.s("mode")); if (mode === "SMTP" && (!f.s("host") || !f.s("from"))) throw new AppError("Enter the mail server and the sender"); await saveSetting(c, "mail", { mode, host: f.s("host"), port: Number(f.s("port")) || 465, user: f.s("user"), from: f.s("from") }, f.s("password") || undefined); return {}; });
export const testMailAction = signed(async (c, f) => { need(c, "settings.manage"); const r = await M.sendMail({ to: f.s("to"), subject: "Globe Bridge CRM: test", body: "This is a test e-mail from your CRM." }); if (r.status !== "SENT" && !r.error?.startsWith("Test mode")) throw new AppError("The e-mail was not sent: {error}", 400, { error: r.error ?? "" }); return { ok: mailMessage(r) }; });
export const aiSettingsAction = signed(async (c, f) => {
  const old = await aiSettings(), provider = z.enum(["anthropic", "openai"]).parse(f.s("provider")), key = f.s("key");
  const v: AiSettings = { ...AI_DEFAULT, provider, model: f.s("model"), enabled: f.b("enabled"), readDocuments: f.b("readDocuments"), dailyLimit: Math.min(Math.max(Number(f.s("dailyLimit")) || 200, 1), 5000) };
  if (!/^[\w.:-]{3,80}$/.test(v.model)) throw new AppError("Enter the model name");
  await saveSetting(c, "ai", v, f.b("forget") || (provider !== old.provider && !key) ? null : key || undefined);
  return {};
});
export const testAiAction = signed(async (c) => { await testAi(c); return { ok: "Connected: the AI answered" }; });
export const tokenAction = signed(async (c, f) => {
  need(c, "ai.use");
  const name = f.s("name"), days = Math.min(Math.max(Number(f.s("days")) || 30, 1), 365), token = `gbk_${randomToken(32)}`;
  if (name.length < 2) throw new AppError("Enter a name");
  const [r] = await db.insert(s.apiTokens).values({ userId: c.user.id, name, tokenHash: sha256(token), tools: f.list("tools"), expiresAt: new Date(Date.now() + days * 864e5) }).returning();
  await audit(db, c, { action: "ACCESS_KEY_CREATED", entity: "access_key", entityId: r.id, summary: name });
  return { ok: "Copy this key now. It is shown only once: {key}", vars: { key: token } };
});
export const revokeTokenAction = signed(async (c, f) => { const [r] = await db.update(s.apiTokens).set({ revokedAt: new Date() }).where(and(eq(s.apiTokens.id, f.s("id")), c.perms.has("settings.manage") ? undefined : eq(s.apiTokens.userId, c.user.id))).returning(); if (!r) throw notFound(); await audit(db, c, { action: "ACCESS_KEY_REVOKED", entity: "access_key", entityId: r.id, summary: r.name }); return {}; });
export const catalogueAction = signed(async (c, f) => {
  need(c, "settings.manage");
  const list = f.s("list"), name = f.s("name"), id = f.s("id"), active = !id || f.b("active");
  if (!name) throw new AppError("Enter a name");
  if (list === "professions") { const v = { name, sector: f.s("sector") || "Services", active }; await (id ? db.update(s.professions).set(v).where(eq(s.professions.id, id)) : db.insert(s.professions).values(v)); }
  else if (list === "departments") { const v = { name, countryCode: f.n("countryCode"), active }; await (id ? db.update(s.departments).set(v).where(eq(s.departments.id, id)) : db.insert(s.departments).values(v)); }
  else if (list === "expenses") await (id ? db.update(s.expenseCategories).set({ name, active }).where(eq(s.expenseCategories.id, id)) : db.insert(s.expenseCategories).values({ name }));
  else if (list === "accounts") await (id ? db.update(s.accounts).set({ name, active }).where(eq(s.accounts.id, id)) : db.insert(s.accounts).values({ name, kind: z.enum(["CASH", "BANK", "CARD"]).parse(f.s("kind")), currency: f.cur() }));
  else if (list === "stages") await db.update(s.stages).set({ name, active: ["NEW", "SUBMITTED", "SHORTLISTED", "EMPLOYER_APPROVED", "INTERVIEW", "COMPLETED", "REJECTED", "CANCELLED"].includes(id) || f.b("active") }).where(eq(s.stages.code, id));
  else throw notFound();
  await audit(db, c, { action: "LIST_CHANGED", entity: list, entityId: id || null, summary: name });
  return {};
});
export const destinationAction = signed(async (c, f) => { need(c, "settings.manage"); await db.update(s.countries).set({ isDestination: f.s("to") === "yes" }).where(eq(s.countries.code, f.s("code"))); await audit(db, c, { action: "LIST_CHANGED", entity: "destinations", entityId: f.s("code") }); return {}; });
export async function verifyStorageAction(): Promise<{ checked: number; bad: { fileName: string; problem: string }[] } | { error: string }> { const c = await A.requireStaff(); let out: Awaited<ReturnType<typeof Files.verifyStorage>> | null = null; const r = await finish(async () => { out = await Files.verifyStorage(c); }); return out ?? { error: r?.error ?? "" }; }

/* ================= assistant ================= */
export type ChatReply = { text?: string; waiting?: { id: string; summary: string }[]; error?: string };
export async function chatAction(history: ChatMsg[]): Promise<ChatReply> {
  const c = await A.requireStaff(); let out: ChatReply = {};
  const list = z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20000) })).min(1).max(60).safeParse(history);
  const r = await finish(async () => { if (!list.success || list.data.at(-1)!.role !== "user") throw new AppError("Write the message"); const x = await chat(c, list.data); out = { text: x.text, waiting: x.waiting }; });
  return r?.error ? { error: r.error } : out;
}
export const decideActionAction = signed(async (c, f) => { await decideAction(c, f.s("id"), f.s("to") === "yes"); return { ok: f.s("to") === "yes" ? "Done" : "Cancelled" }; });
/** Assignment box on the candidate page: only source, companies, department and responsible employee change. */
export const assignAction = signed(async (c, f) => {
  await P.updateCandidate(c, f.s("id"), { ...f.pick("recruiterId", "agencyId", "departmentId", "assignedTo"), sourceType: f.s("sourceType") || "DIRECT" }, { version: Number(f.s("version")) });
  return { ok: "Saved" };
});
/** Ask the candidate for missing files. For WhatsApp the answer carries the prepared message address, opened on the staff phone or computer. */
export async function askCandidateAction(fd: FormData): Promise<Result & { wa?: string | null }> {
  const c = await requireUser(), f = new FormReader(fd);
  if (c.user.mustChangePassword) return { go: "/change-password" };
  let wa: string | null = null;
  const r = await finish(async () => {
    const x = await R.askCandidate(c, { candidateId: f.s("candidateId"), channel: f.s("channel"), locale: f.s("locale"), categories: f.list("categories"), note: f.s("note") || undefined });
    wa = x.whatsapp;
    return { ok: x.status === "SENT" ? "The e-mail was sent" : x.status === "SKIPPED" ? "The e-mail was saved in the outbox (sending is off in this copy)" : "The WhatsApp message is ready. Press send in WhatsApp" };
  });
  return r?.error ? r : { ...r, wa };
}
