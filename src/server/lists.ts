import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { db, s } from "@/db";
import { countryName } from "@/ui/kit";
import type { Locale, T } from "@/i18n/core";
import * as L from "@/lib/labels";
import { CURRENCIES } from "@/lib/money";
import { AppError, can, forbidden, isUuid, need, needAny, today, type Ctx } from "./core";
import { listBusinesses, listJobs, type Kind } from "./business";
import { netPay, partyNameSql, rows } from "./finance";
import { fullName, listCandidates, stageList, type CandidateFilter } from "./people";
import { advanceList, cashFlow, everyAccount, installmentsUntil, receivedByStaff, revenueByPeriod, outstanding, profitAndLoss, profitBy, rangeOf, staffPerformance, type ProfitGroup, type ReportFilter } from "./reports";

/* ================= lists used by screens and exports ================= */
export type Params = Record<string, string | undefined>;
const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const like = (v: string) => `%${v.trim().replace(/[%_\\]/g, "\\$&")}%`;
export function rangeFrom(p: Params) { const k = (["day", "week", "month", "year"] as const).find((x) => x === p.period), r = rangeOf(k ?? "month"); return { from: isDay(p.from) ?? r.from, to: isDay(p.to) ?? r.to }; }
export function reportFilter(p: Params): ReportFilter { const id = (v?: string) => (isUuid(v) ? v : undefined); return { ...rangeFrom(p), currency: CURRENCIES.find((x) => x === p.currency), destination: /^[A-Z]{2}$/.test(p.destination ?? "") ? p.destination : undefined, employerId: id(p.employerId), agencyId: id(p.agencyId), recruiterId: id(p.recruiterId), staffId: id(p.staffId) }; }
export const candidateFilter = (p: Params): CandidateFilter => {
  const uid = (v?: string) => (isUuid(v) ? v : undefined), cc = (v?: string) => (/^[A-Z]{2}$/.test(v ?? "") ? v : undefined);
  return { q: p.q, nationality: cc(p.nationality), residence: cc(p.residence), destination: cc(p.destination), preferred: cc(p.preferred), professionId: uid(p.professionId), stage: p.stage, language: p.language, agencyId: uid(p.agencyId), recruiterId: uid(p.recruiterId), employerId: uid(p.employerId), staffId: uid(p.staffId), departmentId: uid(p.departmentId), availability: p.availability, source: p.source, status: ["ACTIVE", "DRAFT", "ARCHIVED"].includes(p.status ?? "") ? p.status : undefined, missing: p.missing, money: p.money, page: Number(p.page) || 1 };
};
export type PaymentRow = { id: string; number: string; receipt_no: string | null; direction: "IN" | "OUT"; kind: string; amount: string; currency: string; method: string; paid_on: string; status: string; party_type: string; party_id: string | null; party: string; account: string; entered: string | null; unallocated: string; for_candidate: string | null; own: boolean; is_advance: boolean; note: string | null; bank_ref: string | null };
/** Accounting sees everything; other staff see only what they entered or collected themselves. */
export async function listPayments(c: Ctx, p: Params, limit = 300): Promise<PaymentRow[]> {
  need(c, "finance.record");
  const w: SQL[] = [can(c, "finance.view") ? sql`true` : sql`(p.entered_by = ${c.user.id} or p.collected_by = ${c.user.id})`];
  if (!can(c, "finance.costs")) w.push(sql`(p.direction = 'IN' or p.kind = 'REFUND')`);
  if (p.status) w.push(sql`p.status = ${p.status}`);
  if (p.direction) w.push(sql`p.direction = ${p.direction}`);
  if (p.currency) w.push(sql`p.currency::text = ${p.currency}`);
  if (isDay(p.from)) w.push(sql`p.paid_on >= ${p.from}`);
  if (isDay(p.to)) w.push(sql`p.paid_on <= ${p.to}`);
  if (isUuid(p.account)) w.push(sql`p.account_id = ${p.account}`);
  if (p.method && ["CASH", "BANK_TRANSFER", "CARD", "OTHER"].includes(p.method)) w.push(sql`p.method = ${p.method}`);
  if (isUuid(p.staff)) w.push(sql`p.entered_by = ${p.staff}`);
  if (isUuid(p.candidate)) w.push(sql`((p.party_type = 'CANDIDATE' and p.party_id = ${p.candidate}) or p.for_candidate_id = ${p.candidate} or exists (select 1 from allocations l join obligations o on o.id = l.obligation_id where l.payment_id = p.id and o.candidate_id = ${p.candidate}))`);
  if (p.advance === "1") w.push(sql`x.is_advance`);
  if (p.q?.trim()) w.push(sql`concat_ws(' ', p.number, p.receipt_no, p.bank_ref, ${partyNameSql("p")}) ilike ${like(p.q)}`);
  return rows<PaymentRow>(db, sql`select p.id, p.number, p.receipt_no, p.direction, p.kind, p.amount, p.currency, p.method, p.paid_on, p.status, p.party_type, p.party_id, ${partyNameSql("p")} as party, a.name as account, u.name as entered, p.unallocated, (select concat_ws(' ', first_name, second_name, last_name) from candidates where id = p.for_candidate_id) as for_candidate, p.entered_by = ${c.user.id} as own, x.is_advance, x.note, x.bank_ref
    from v_payments p join payments x on x.id = p.id join accounts a on a.id = p.account_id left join users u on u.id = p.entered_by where ${sql.join(w, sql` and `)} order by (p.status = 'PENDING') desc, p.paid_on desc, p.created_at desc limit ${limit}`);
}
export async function listInvoices(c: Ctx, p: Params = {}, limit = 300) {
  needAny(c, "finance.view", "finance.invoice");
  const w: SQL[] = [sql`i.status <> 'DISCARDED'`];
  if (p.status) w.push(sql`i.status = ${p.status}`);
  if (p.q?.trim()) w.push(sql`concat_ws(' ', i.number, ${partyNameSql("i")}) ilike ${like(p.q)}`);
  if (isDay(p.from)) w.push(sql`i.issue_date >= ${p.from}`);
  if (isDay(p.to)) w.push(sql`i.issue_date <= ${p.to}`);
  return rows<{ id: string; number: string | null; type: string; status: string; party_type: string; party: string; currency: string; issue_date: string | null; due_date: string | null; total: string; balance: string }>(db, sql`
    select i.id, i.number, i.type, i.status, i.party_type, ${sql.raw(`(CASE i.party_type WHEN 'CANDIDATE' THEN (SELECT concat_ws(' ', first_name, second_name, last_name) FROM candidates WHERE id = i.party_id) WHEN 'AGENCY' THEN (SELECT name FROM agencies WHERE id = i.party_id) ELSE (SELECT name FROM employers WHERE id = i.party_id) END)`)} as party,
      i.currency, i.issue_date, i.due_date, coalesce(sum(l.amount), 0) as total, coalesce(sum(case when i.type = 'ADVANCE' then greatest(l.amount - v.settled, 0) else v.balance end), 0) as balance
    from invoices i left join invoice_lines l on l.invoice_id = i.id left join v_obligations v on v.id = l.obligation_id where ${sql.join(w.map((x) => x), sql` and `)} group by i.id order by i.created_at desc limit ${limit}`);
}
export async function listExpenses(c: Ctx, p: Params = {}, limit = 300) {
  needAny(c, "expenses.create", "expenses.approve", "finance.costs");
  const w: SQL[] = [can(c, "expenses.approve") || can(c, "finance.costs") ? sql`true` : sql`e.created_by = ${c.user.id}`];
  if (p.status) w.push(sql`e.status = ${p.status}`);
  if (isUuid(p.categoryId)) w.push(sql`e.category_id = ${p.categoryId}`);
  if (p.currency) w.push(sql`e.currency::text = ${p.currency}`);
  if (isDay(p.from)) w.push(sql`e.incurred_on >= ${p.from}`);
  if (isDay(p.to)) w.push(sql`e.incurred_on <= ${p.to}`);
  return rows<{ id: string; ref: string; category: string; description: string; vendor: string | null; amount: string; currency: string; incurred_on: string; status: string; by: string | null; obligation_id: string | null; balance: string | null; pay_status: string | null; doc: string | null; note: string | null; candidate: string | null }>(db, sql`
    select e.id, e.ref, k.name as category, e.description, e.vendor, e.amount, e.currency, e.incurred_on, e.status, u.name as by, e.obligation_id, v.balance, v.pay_status, e.decision_note as note, (select d.id from documents d where d.owner_type = 'EXPENSE' and d.owner_id = e.id::text and d.removed_at is null order by d.created_at desc limit 1) as doc,
      (select concat_ws(' ', first_name, last_name) from candidates where id = e.candidate_id) as candidate
    from expenses e join expense_categories k on k.id = e.category_id left join users u on u.id = e.created_by left join v_obligations v on v.id = e.obligation_id where ${sql.join(w, sql` and `)} order by (e.status = 'PENDING') desc, e.incurred_on desc, e.created_at desc limit ${limit}`);
}
export async function payrollOf(c: Ctx, month: string) {
  need(c, "payroll.manage");
  const [run] = await db.select().from(s.payrollRuns).where(eq(s.payrollRuns.month, month));
  if (!run) return { run: null, items: [] };
  const items = await db.select({ i: s.payrollItems, name: s.users.name }).from(s.payrollItems).innerJoin(s.users, eq(s.users.id, s.payrollItems.userId)).where(eq(s.payrollItems.runId, run.id)).orderBy(asc(s.users.name));
  const ob = await rows<{ id: string; settled: string; balance: string; pay_status: string }>(db, sql`select id, settled, balance, pay_status from v_obligations where category = 'SALARY' and id in (select obligation_id from payroll_items where run_id = ${run.id})`);
  return { run, items: items.map((x) => ({ ...x, net: netPay(x.i), paid: ob.find((o) => o.id === x.i.obligationId) ?? null })) };
}

/* ================= choices for forms ================= */
const names = (x: typeof s.employers) => db.select({ id: x.id, name: x.name }).from(x).where(sql`${x.status} <> 'ARCHIVED'`).orderBy(asc(x.name));
export async function options(t: T, l: Locale) {
  const [countries, professions, departments, stages, employers, agencies, recruiters, staff, services, accounts, expenses] = await Promise.all([
    db.select().from(s.countries), db.select().from(s.professions).where(eq(s.professions.active, true)), db.select().from(s.departments).where(eq(s.departments.active, true)).orderBy(asc(s.departments.name)), stageList(),
    names(s.employers), names(s.agencies as unknown as typeof s.employers), names(s.recruiters as unknown as typeof s.employers),
    db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.status, "ACTIVE"), sql`${s.users.role} not in ('AGENCY_USER','EMPLOYER_USER','CANDIDATE_USER')`)).orderBy(asc(s.users.name)),
    db.select().from(s.services).where(eq(s.services.active, true)).orderBy(asc(s.services.countryCode), asc(s.services.name)), db.select().from(s.accounts).where(eq(s.accounts.active, true)).orderBy(asc(s.accounts.currency), asc(s.accounts.name)), db.select().from(s.expenseCategories).where(eq(s.expenseCategories.active, true)).orderBy(asc(s.expenseCategories.name)),
  ]);
  const by = (a: { l: string }, b: { l: string }) => a.l.localeCompare(b.l, l), o = (x: { id: string; name: string }) => ({ v: x.id, l: x.name });
  const land = (x: { code: string }) => ({ v: x.code, l: countryName(x.code, l) });
  return {
    countries: countries.map(land).sort(by), destinations: countries.filter((x) => x.isDestination).sort((a, b) => a.sort - b.sort).map(land), professions: professions.map((x) => ({ v: x.id, l: t(x.name) })).sort(by), departments: departments.map((x) => ({ v: x.id, l: t(x.name) })),
    stages: stages.filter((x) => x.active).map((x) => ({ v: x.code, l: t(x.name) })), stageRows: stages, employers: employers.map(o), agencies: agencies.map(o), recruiters: recruiters.map(o), staff: staff.map(o), services: services.map((x) => ({ v: x.id, l: `${countryName(x.countryCode, l)} · ${x.name}`, country: x.countryCode })),
    accounts: accounts.map((x) => ({ v: x.id, l: `${x.name} (${x.currency})`, currency: x.currency })), expenses: expenses.map((x) => ({ v: x.id, l: t(x.name) })), currencies: CURRENCIES.map((x) => ({ v: x, l: x })),
  };
}
export const mapOptions = (t: T, m: Record<string, string>) => Object.entries(m).map(([v, l]) => ({ v, l: t(l) }));

/* ================= reports: the same table on screen, in Excel, CSV and PDF ================= */
export type Cell = string | number | null;
export type Table = { title: string; sub?: string; cols: { h: string; num?: boolean; cur?: boolean }[]; rows: Cell[][] };
export const REPORTS: Record<string, string> = {
  "cash": "Money in and out", "profit-loss": "Profit and loss", "accounts": "Accounts of everyone", "advances": "Advances not used yet", "installments": "Installments to collect and pay", "outstanding-in": "Owed to us", "outstanding-out": "Owed by us", "by-candidate": "Profit by candidate", "by-recruiter": "Profit by recruitment company", "by-agency": "Profit by agency", "by-employer": "Profit by employer", "by-destination": "Profit by destination", "by-staff": "Profit by employee", "by-service": "Profit by service", "revenue-months": "Revenue by month", "revenue-years": "Revenue by year", "received-by-staff": "Money received per employee",
  "payments": "Payments", "invoices": "Invoices", "expenses": "Expenses", "payroll": "Payroll", "staff": "Staff performance",
};
/** Which permission opens which report. */
export function mayReport(c: Ctx, name: string) {
  if (name === "payments") return can(c, "finance.view") && can(c, "finance.record");
  if (["invoices", "outstanding-in", "advances", "installments", "revenue-months", "revenue-years", "received-by-staff"].includes(name)) return can(c, "finance.view");
  if (name === "payroll") return can(c, "payroll.manage");
  if (name === "staff") return can(c, "reports.view");
  return can(c, "finance.view") && can(c, "finance.costs");
}
export async function dataset(c: Ctx, name: string, p: Params, t: T, l: Locale): Promise<Table> {
  const money = (v: string | null) => (v === null ? null : Number(v).toFixed(v.endsWith("0") ? 2 : 3)), f = reportFilter(p), sub = `${f.from} – ${f.to}${f.currency ? ` · ${f.currency}` : ""}`;
  const C = (h: string, kind?: "num" | "cur") => ({ h: t(h), num: !!kind, cur: kind === "cur" });
  if (name in REPORTS) { if (!mayReport(c, name)) throw forbidden(); }
  const title = t(REPORTS[name] ?? "");
  switch (name) {
    case "cash": return { title, sub, cols: [C("Currency"), C("Received", "cur"), C("Paid", "cur"), C("Refunds", "cur"), C("Net", "cur")], rows: (await cashFlow(f)).map((r) => [r.currency, money(r.received), money(r.paid), money(r.refunds), money(r.net)]) };
    case "profit-loss": return { title, sub, cols: [C("Currency"), C("Candidate and agency services", "cur"), C("Employer fees", "cur"), C("Other income", "cur"), C("Revenue", "cur"), C("Recruitment costs", "cur"), C("Gross profit", "cur"), C("Office expenses", "cur"), C("Salaries", "cur"), C("Net profit", "cur")], rows: (await profitAndLoss(f)).map((r) => [r.currency, ...[r.services, r.employerFees, r.otherIncome, r.revenue, r.direct, r.gross, r.expenses, r.salaries, r.net].map(money)]) };
    case "outstanding-in": case "outstanding-out": return { title, sub: today(), cols: [C("Reference"), C("Type"), C("Name"), C("Candidate"), C("For"), C("Currency"), C("Original amount", "cur"), C("Additional amounts", "cur"), C("Total amount", "cur"), C(name.endsWith("in") ? "Received" : "Paid", "cur"), C("Balance", "cur"), C("Status")], rows: (await outstanding(name.endsWith("in") ? "IN" : "OUT", f)).map((r) => [r.ref, t(L.PARTY[r.party_type]), r.party, r.candidate, r.description, r.currency, money(r.original), money(r.additional), money(r.amount), money(r.settled), money(r.balance), t(Number(r.settled) > 0 ? "Partially paid" : "Unpaid")]) };
    case "revenue-months": case "revenue-years": { const g = { ...f, from: name === "revenue-years" && !isDay(p.from) ? "2000-01-01" : f.from }; return { title, sub: `${g.from} – ${g.to}${f.currency ? ` · ${f.currency}` : ""}`, cols: [C(name === "revenue-years" ? "Year" : "Month"), C("Currency"), C("Fees that became due", "cur"), C("Received", "cur"), C("Of which advances", "cur"), C("Refunds", "cur")], rows: (await revenueByPeriod(name === "revenue-years" ? "year" : "month", g)).map((r) => [r.period, r.currency, ...[r.fees, r.received, r.advances, r.refunds].map(money)]) }; }
    case "received-by-staff": return { title, sub, cols: [C("Employee"), C("Currency"), C("Payments", "num"), C("Received", "cur"), C("Of which advances", "cur"), C("Waiting for confirmation", "cur")], rows: (await receivedByStaff(f)).map((r) => [r.name, r.currency, r.n, ...[r.confirmed, r.advances, r.waiting].map(money)]) };
    case "accounts": return { title, sub: today(), cols: [C("Type"), C("Name"), C("Currency"), C("Agreed (to us)", "cur"), C("Received", "cur"), C("Owed to us", "cur"), C("Agreed (by us)", "cur"), C("Paid", "cur"), C("Owed by us", "cur"), C("Advance received, not used", "cur"), C("Advance paid, not used", "cur")], rows: (await everyAccount(f.currency)).map((r) => [t(L.PARTY[r.party_type]), r.party, r.currency, ...[r.charged, r.received, r.open_in, r.cost, r.paid, r.open_out, r.advance_in, r.advance_out].map(money)]) };
    case "advances": return { title, sub: today(), cols: [C("Date"), C("Number"), C("Direction"), C("Type"), C("Name"), C("For candidate"), C("Currency"), C("Amount", "cur"), C("Used", "cur"), C("Given back", "cur"), C("Not used", "cur")], rows: (await advanceList(can(c, "finance.costs") ? undefined : "IN", f.currency)).map((r) => [r.paid_on, r.receipt_no ?? r.number, t(r.direction === "IN" ? "Received" : "Paid"), t(L.PARTY[r.party_type]), r.party, r.for_candidate, r.currency, ...[r.amount, r.allocated, r.returned, r.unallocated].map(money)]) };
    case "installments": return { title, sub: `${t("Late, and due until")} ${f.to}${f.currency ? ` · ${f.currency}` : ""}`, cols: [C("Due date"), C("Status"), C("Installment"), C("Direction"), C("Type"), C("Name"), C("Candidate"), C("For"), C("Currency"), C("Amount", "cur"), C("Paid", "cur"), C("Balance", "cur")], rows: (await installmentsUntil(f.to, { currency: f.currency, direction: can(c, "finance.costs") ? undefined : "IN" })).map((r) => [r.due_on, t(r.due_on < today() ? "Late" : "To come"), `${r.no}/${r.count}`, t(r.direction === "IN" ? "Owed to us" : "Owed by us"), t(L.PARTY[r.party_type]), r.party, r.candidate, r.description, r.currency, money(r.amount), money(r.paid), money(r.remaining)]) };
    case "payments": return { title, sub, cols: [C("Number"), C("Receipt"), C("Date"), C("Direction"), C("Name"), C("Method"), C("Account"), C("Currency"), C("Amount", "cur"), C("Status"), C("Entered by"), C("Advance"), C("Note")], rows: (await listPayments(c, { ...p, from: f.from, to: f.to }, 10000)).map((r) => [r.number, r.receipt_no, r.paid_on, t(r.direction === "IN" ? "Received" : "Paid"), r.party, t(L.METHOD[r.method]), r.account, r.currency, money(r.amount), t(L.MONEY_STATUS[r.status]), r.entered, r.is_advance ? t("Yes") : "", r.note]) };
    case "invoices": return { title, sub, cols: [C("Number"), C("Date"), C("Due date"), C("Name"), C("Currency"), C("Total amount", "cur"), C("Balance", "cur"), C("Status")], rows: (await listInvoices(c, { ...p, from: f.from, to: f.to }, 10000)).map((r) => [r.number, r.issue_date, r.due_date, r.party, r.currency, money(r.total), money(r.balance), t(L.INV_STATUS[r.status])]) };
    case "expenses": return { title, sub, cols: [C("Reference"), C("Date"), C("Category"), C("Description"), C("Vendor"), C("Currency"), C("Amount", "cur"), C("Status"), C("Entered by")], rows: (await listExpenses(c, { ...p, from: f.from, to: f.to }, 10000)).map((r) => [r.ref, r.incurred_on, t(r.category), r.description, r.vendor, r.currency, money(r.amount), t(L.DOC_STATUS[r.status]), r.by]) };
    case "payroll": { const m = /^\d{4}-\d{2}$/.test(p.month ?? "") ? p.month! : f.from.slice(0, 7), x = await payrollOf(c, m); return { title, sub: m, cols: [C("Employee"), C("Currency"), C("Base salary", "cur"), C("Commission", "cur"), C("Bonus", "cur"), C("Deduction", "cur"), C("Net salary", "cur"), C("Paid", "cur"), C("Balance", "cur")], rows: x.items.map((i) => [i.name, i.i.currency, ...[i.i.base, i.i.commission, i.i.bonus, i.i.deduction, i.net, i.paid?.settled ?? "0.000", i.paid?.balance ?? i.net].map(money)]) }; }
    case "staff": return { title, sub, cols: [C("Employee"), C("Role"), C("Candidates added", "num"), C("Applications", "num"), C("Stage moves", "num"), C("Completed", "num"), C("Tasks done", "num"), C("Tasks late", "num")], rows: (await staffPerformance(c, f)).map((r) => [r.name, t(L.ROLE[r.role]), r.added, r.applications, r.moves, r.completed, r.tasks, r.overdue]) };
  }
  if (name.startsWith("by-") && name in REPORTS) {
    const g = name.slice(3) as ProfitGroup;
    return { title, sub, cols: [C("Name"), C("Currency"), C("Income", "cur"), C("Costs", "cur"), C("Profit", "cur"), C("Received", "cur"), C("Paid", "cur"), C("Still owed to us", "cur")], rows: (await profitBy(g, f, 2000)).map((r) => [g === "destination" ? countryName(r.name, l) : r.name, r.currency, ...[r.income, r.cost, r.profit, r.received, r.paid, r.open].map(money)]) };
  }
  need(c, "data.export");
  if (name === "candidates") {
    const r = await listCandidates(c, { ...candidateFilter(p), ids: p.ids?.split(",").filter(isUuid), page: 1, size: 5000 }), money2 = can(c, "finance.view"), priv = can(c, "documents.private");
    return { title: t("Candidates"), sub: today(), cols: [C("Reference"), C("Name"), C("Nationality"), C("Date of birth"), C("Phone"), C("E-mail"), ...(priv ? [C("Passport number"), C("Passport expiry date")] : []), C("Main profession"), C("Years of experience", "num"), C("Destination"), C("Stage"), C("Source"), C("Recruitment company"), C("Agency"), C("Responsible"), ...(money2 ? [C("Balance")] : [])], rows: r.list.map((x) => [x.k.ref, fullName(x.k), countryName(x.k.nationality, l), x.k.dateOfBirth, x.k.phone, x.k.email, ...(priv ? [x.k.passportNo, x.k.passportExpiresOn] : []), x.profession && t(x.profession), x.k.yearsExperience, x.apps.map((a) => countryName(a.destination, l)).join(", "), x.apps.map((a) => a.stage).join(", "), t(L.SOURCE[x.k.sourceType]), x.recruiter, x.agency, x.staff, ...(money2 ? [x.money.map((m) => `${m.currency} ${money(m.balance)}`).join(", ")] : [])]) };
  }
  if (name === "employers" || name === "agencies" || name === "recruiters") return { title: t({ employers: "Employers", agencies: "Agencies", recruiters: "Recruitment companies" }[name]), sub: today(), cols: [C("Name"), C("Country"), C("City"), C("Contact person"), C("E-mail"), C("Phone"), C("Status"), C("Candidates", "num"), C("In progress", "num")], rows: (await listBusinesses(c, name as Kind, { q: p.q, country: p.country, status: p.status })).map((x) => [x.b.name, countryName(x.b.countryCode, l), x.b.city, x.b.contactPerson, x.b.email, x.b.phone, t(L.BIZ_STATUS[x.b.status]), x.candidates, x.active]) };
  if (name === "jobs") return { title: t("Jobs"), sub: today(), cols: [C("Reference"), C("Job title"), C("Employer"), C("Destination"), C("Workers", "num"), C("Candidates", "num"), C("Status"), C("Deadline")], rows: (await listJobs(c, { q: p.q, destination: p.destination, status: p.status })).map((x) => [x.j.ref, x.j.title, x.employer, countryName(x.j.destination, l), x.j.workers, x.applied, t(L.JOB_STATUS[x.j.status]), x.j.deadline]) };
  if (name === "audit") { need(c, "audit.view"); const r = await db.select().from(s.auditLogs).orderBy(desc(s.auditLogs.id)).limit(10000); return { title: t("Activity log"), sub: today(), cols: [C("Date"), C("Person"), C("Action"), C("Description")], rows: r.map((x) => [x.at.toISOString(), x.actorLabel, x.action, x.summary]) }; }
  throw new AppError("Not found", 404);
}
