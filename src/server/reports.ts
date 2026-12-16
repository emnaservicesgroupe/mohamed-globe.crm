import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { add, sub } from "@/lib/money";
import { can, need, needAny, today, type Ctx } from "./core";
import { partyNameSql, rows, waitingAdvances, type Advance, type Party } from "./finance";

export type Range = { from: string; to: string };
export type ReportFilter = Range & { currency?: string; destination?: string; employerId?: string; agencyId?: string; recruiterId?: string; staffId?: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
export function rangeOf(kind: "day" | "week" | "month" | "year", day = today()): Range {
  const d = utc(day), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (kind === "day") return { from: day, to: day };
  if (kind === "week") { const back = (d.getUTCDay() + 6) % 7, a = new Date(d); a.setUTCDate(d.getUTCDate() - back); const b = new Date(a); b.setUTCDate(a.getUTCDate() + 6); return { from: iso(a), to: iso(b) }; }
  if (kind === "month") return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(new Date(Date.UTC(y, m + 1, 0))) };
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/** Filters on the application behind an amount. Amounts without an application (rent, salaries) only match when no such filter is set. */
function appFilter(f: ReportFilter, col: string): SQL {
  const parts: SQL[] = [];
  if (f.destination) parts.push(sql`a.destination = ${f.destination}`);
  if (f.employerId) parts.push(sql`a.employer_id = ${f.employerId}`);
  if (f.agencyId) parts.push(sql`a.agency_id = ${f.agencyId}`);
  if (f.recruiterId) parts.push(sql`a.recruiter_id = ${f.recruiterId}`);
  if (f.staffId) parts.push(sql`a.assigned_to = ${f.staffId}`);
  return parts.length ? sql`and exists (select 1 from applications a where a.id = ${sql.raw(col)} and ${sql.join(parts, sql` and `)})` : sql``;
}
const narrowed = (f: ReportFilter) => !!(f.destination || f.employerId || f.agencyId || f.recruiterId || f.staffId);

/** Money that really moved. With a filter, only the part of each payment that belongs to matching applications counts. */
export async function cashFlow(f: ReportFilter) {
  const cur = f.currency ? sql`and p.currency = ${f.currency}` : sql``;
  const q = narrowed(f)
    ? sql`select p.currency, coalesce(sum(l.amount) filter (where p.direction = 'IN'), 0) as received, coalesce(sum(l.amount) filter (where p.direction = 'OUT'), 0) as paid,
            coalesce(sum(l.amount) filter (where p.direction = 'OUT' and p.kind = 'REFUND'), 0) as refunds
          from payments p join allocations l on l.payment_id = p.id join obligations o on o.id = l.obligation_id
          where p.status = 'CONFIRMED' and p.paid_on between ${f.from} and ${f.to} ${cur} ${appFilter(f, "o.application_id")} group by p.currency order by 1`
    : sql`select p.currency, coalesce(sum(p.amount) filter (where p.direction = 'IN'), 0) as received, coalesce(sum(p.amount) filter (where p.direction = 'OUT'), 0) as paid,
            coalesce(sum(p.amount) filter (where p.direction = 'OUT' and p.kind = 'REFUND'), 0) as refunds
          from payments p where p.status = 'CONFIRMED' and p.paid_on between ${f.from} and ${f.to} ${cur} group by p.currency order by 1`;
  return (await rows<{ currency: string; received: string; paid: string; refunds: string }>(db, q)).map((r) => ({ ...r, net: sub(r.received, r.paid) }));
}
/** Earned income and incurred costs (not cash). */
export async function profitAndLoss(f: ReportFilter) {
  const r = await rows<{ currency: string; category: string; amount: string }>(db, sql`
    select l.currency, case when l.direction = 'IN' then l.credit_account else l.debit_account end as category, sum(l.amount) as amount
    from v_ledger l where l.source in ('OBLIGATION','ADJUSTMENT') and l.day between ${f.from} and ${f.to} ${f.currency ? sql`and l.currency = ${f.currency}` : sql``} ${appFilter(f, "l.application_id")}
    group by 1, 2 order by 1, 2`);
  return [...new Set(r.map((x) => x.currency))].map((currency) => {
    const g = (k: string) => r.find((x) => x.currency === currency && x.category === k)?.amount ?? "0.000";
    const revenue = add(g("SERVICE"), g("EMPLOYER_FEE"), g("OTHER_INCOME")), direct = g("RECRUITMENT_COST"), expenses = g("EXPENSE"), salaries = g("SALARY");
    const gross = sub(revenue, direct);
    return { currency, services: g("SERVICE"), employerFees: g("EMPLOYER_FEE"), otherIncome: g("OTHER_INCOME"), revenue, direct, gross, expenses, salaries, net: sub(sub(gross, expenses), salaries) };
  });
}
/** Still open today, per currency. `due` is already owed; `agreed` waits for its stage. Advances and overpayments (`credit`) are shown apart, never netted. */
export async function openBalances(f: Partial<ReportFilter> = {}) {
  const x = { from: "", to: "", ...f };
  type Open = { party_type: string; direction: "IN" | "OUT"; currency: string; due: string; agreed: string; credit: string; overdue: string };
  const list = await rows<Open>(db, sql`
    with plan as (select obligation_id, coalesce(sum(remaining) filter (where due_on < ${today()}), 0) as late from v_installments group by 1)
    select v.party_type, v.direction, v.currency, coalesce(sum(v.balance) filter (where v.balance > 0 and v.recognised_on is not null), 0) as due,
      coalesce(sum(v.balance) filter (where v.balance > 0 and v.recognised_on is null), 0) as agreed, coalesce(-sum(v.balance) filter (where v.balance < 0), 0) as credit,
      coalesce(sum(plan.late), 0) + coalesce(sum(v.balance) filter (where plan.obligation_id is null and v.balance > 0 and coalesce(v.due_on, (select min(i.due_date) from invoice_lines l join invoices i on i.id = l.invoice_id where l.obligation_id = v.id and i.status = 'ISSUED')) < ${today()}), 0) as overdue
    from v_obligations v left join plan on plan.obligation_id = v.id where v.balance <> 0 ${f.currency ? sql`and v.currency = ${f.currency}` : sql``} ${appFilter(x, "v.application_id")} group by 1, 2, 3 order by 2, 1, 3`);
  if (!narrowed(x)) for (const a of await advanceTotals(f.currency)) {
    const r = list.find((o) => o.party_type === a.party_type && o.direction === a.direction && o.currency === a.currency);
    if (r) r.credit = add(r.credit, a.amount); else list.push({ party_type: a.party_type, direction: a.direction, currency: a.currency, due: "0.000", agreed: "0.000", credit: a.amount, overdue: "0.000" });
  }
  return list;
}
/** Advances not used yet. IN = we hold money of others; OUT = others hold our money. */
export const advanceTotals = (currency?: string) => rows<{ direction: "IN" | "OUT"; party_type: Party; currency: string; amount: string; n: number }>(db, sql`
  select direction, party_type, currency, sum(unallocated) as amount, count(*)::int as n from v_payments where status = 'CONFIRMED' and kind = 'PAYMENT' and unallocated > 0 ${currency ? sql`and currency = ${currency}` : sql``} group by 1, 2, 3 order by 1, 3, 2`);
export const advanceList = (direction?: "IN" | "OUT", currency?: string): Promise<Advance[]> => waitingAdvances(db, sql`true ${direction ? sql`and p.direction = ${direction}` : sql``} ${currency ? sql`and p.currency = ${currency}` : sql``}`);
export type DuePart = { id: string; obligation_id: string; no: number; count: number; due_on: string; direction: "IN" | "OUT"; party_type: Party; party_id: string | null; party: string; candidate_id: string | null; candidate: string | null; description: string; currency: string; amount: string; paid: string; remaining: string };
/** Installments that are still open and due up to a day. The late ones are always included. */
export const installmentsUntil = (to: string, f: { direction?: "IN" | "OUT"; currency?: string } = {}, limit = 5000) => rows<DuePart>(db, sql`
  select i.id, i.obligation_id, i.no, i.count, i.due_on, i.direction, i.party_type, i.party_id, ${partyNameSql("i")} as party, i.candidate_id, (select concat_ws(' ', first_name, second_name, last_name) from candidates where id = i.candidate_id) as candidate, i.description, i.currency, i.amount, i.paid, i.remaining
  from v_installments i where i.remaining > 0 and i.due_on <= ${to} ${f.direction ? sql`and i.direction = ${f.direction}` : sql``} ${f.currency ? sql`and i.currency = ${f.currency}` : sql``} order by i.due_on, i.ref, i.no limit ${limit}`);
export const installmentTotals = () => rows<{ direction: "IN" | "OUT"; currency: string; late: string; soon: string; late_n: number; soon_n: number }>(db, sql`
  select direction, currency, coalesce(sum(remaining) filter (where due_on < ${today()}), 0) as late, coalesce(sum(remaining) filter (where due_on between ${today()} and ${today()}::date + 30), 0) as soon,
    count(*) filter (where due_on < ${today()})::int as late_n, count(*) filter (where due_on between ${today()} and ${today()}::date + 30)::int as soon_n from v_installments where remaining > 0 group by 1, 2 order by 1, 2`);
/** One line per person or company and currency: everything agreed, moved, open and paid in advance. */
export const everyAccount = (currency?: string) => rows<{ party_type: Party; party_id: string | null; party: string; currency: string; charged: string; received: string; open_in: string; cost: string; paid: string; open_out: string; advance_in: string; advance_out: string }>(db, sql`
  with o as (select party_type, party_id, party_label, currency, coalesce(sum(amount) filter (where direction='IN'),0) as charged, coalesce(sum(settled) filter (where direction='IN'),0) as received, coalesce(sum(balance) filter (where direction='IN'),0) as open_in,
      coalesce(sum(amount) filter (where direction='OUT'),0) as cost, coalesce(sum(settled) filter (where direction='OUT'),0) as paid, coalesce(sum(balance) filter (where direction='OUT'),0) as open_out from v_obligations group by 1, 2, 3, 4),
  a as (select party_type, party_id, party_label, currency, coalesce(sum(unallocated) filter (where direction='IN'),0) as advance_in, coalesce(sum(unallocated) filter (where direction='OUT'),0) as advance_out from v_payments where status='CONFIRMED' and kind='PAYMENT' and unallocated > 0 group by 1, 2, 3, 4),
  x as (select coalesce(o.party_type, a.party_type) as party_type, coalesce(o.party_id, a.party_id) as party_id, coalesce(o.party_label, a.party_label) as party_label, coalesce(o.currency, a.currency) as currency, o.charged, o.received, o.open_in, o.cost, o.paid, o.open_out, a.advance_in, a.advance_out
    from o full join a on a.party_type = o.party_type and a.currency = o.currency and a.party_id is not distinct from o.party_id and coalesce(a.party_label,'') = coalesce(o.party_label,''))
  select x.party_type, x.party_id, ${partyNameSql("x")} as party, x.currency, coalesce(charged,0) as charged, coalesce(received,0) as received, coalesce(open_in,0) as open_in, coalesce(cost,0) as cost, coalesce(paid,0) as paid, coalesce(open_out,0) as open_out, coalesce(advance_in,0) as advance_in, coalesce(advance_out,0) as advance_out
  from x where ${currency ? sql`x.currency = ${currency}` : sql`true`} order by x.party_type, 3, x.currency`);
export const cashBalances = () => rows<{ id: string; name: string; kind: string; currency: string; balance: string }>(db, sql`
  select a.id, a.name, a.kind, a.currency, coalesce(sum(case p.direction when 'IN' then p.amount else -p.amount end), 0) as balance
  from accounts a left join payments p on p.account_id = a.id and p.status = 'CONFIRMED' where a.active or p.id is not null group by a.id order by a.currency, a.name`);
export const pendingMoney = () => rows<{ currency: string; received: string; paid: string; n: number }>(db, sql`
  select currency, coalesce(sum(amount) filter (where direction = 'IN'), 0) as received, coalesce(sum(amount) filter (where direction = 'OUT'), 0) as paid, count(*)::int as n from payments where status = 'PENDING' group by 1 order by 1`);

const GROUPS = {
  candidate: { key: "v.candidate_id", name: "(select concat_ws(' ', first_name, second_name, last_name) || ' · ' || ref from candidates where id = v.candidate_id)", join: "" },
  recruiter: { key: "a.recruiter_id", name: "(select name from recruiters where id = a.recruiter_id)", join: "join applications a on a.id = v.application_id" },
  agency: { key: "a.agency_id", name: "(select name from agencies where id = a.agency_id)", join: "join applications a on a.id = v.application_id" },
  employer: { key: "a.employer_id", name: "(select name from employers where id = a.employer_id)", join: "join applications a on a.id = v.application_id" },
  destination: { key: "a.destination", name: "a.destination", join: "join applications a on a.id = v.application_id" },
  staff: { key: "a.assigned_to", name: "(select name from users where id = a.assigned_to)", join: "join applications a on a.id = v.application_id" },
  service: { key: "a.service_id", name: "(select name from services where id = a.service_id)", join: "join applications a on a.id = v.application_id" },
} as const;
export type ProfitGroup = keyof typeof GROUPS;
/** Profit of the amounts that became due in the period, grouped one way at a time. */
export async function profitBy(group: ProfitGroup, f: ReportFilter, limit = 200) {
  const g = GROUPS[group];
  const r = await rows<{ id: string; name: string; currency: string; income: string; cost: string; received: string; paid: string; open: string }>(db, sql`
    select ${sql.raw(g.key)}::text as id, ${sql.raw(g.name)} as name, v.currency, coalesce(sum(v.amount) filter (where v.direction = 'IN'), 0) as income, coalesce(sum(v.amount) filter (where v.direction = 'OUT'), 0) as cost,
      coalesce(sum(v.settled) filter (where v.direction = 'IN'), 0) as received, coalesce(sum(v.settled) filter (where v.direction = 'OUT'), 0) as paid, coalesce(sum(v.balance) filter (where v.direction = 'IN'), 0) as open
    from v_obligations v ${sql.raw(g.join)} where ${sql.raw(g.key)} is not null and v.recognised_on between ${f.from} and ${f.to} ${f.currency ? sql`and v.currency = ${f.currency}` : sql``} ${appFilter(f, "v.application_id")}
    group by 1, 2, 3 order by coalesce(sum(case v.direction when 'IN' then v.amount else -v.amount end), 0) desc limit ${limit}`);
  return r.map((x) => ({ ...x, profit: sub(x.income, x.cost) }));
}
export async function outstanding(direction: "IN" | "OUT", f: Partial<ReportFilter> = {}, limit = 500) {
  return rows<{ id: string; ref: string; party_type: string; party_id: string | null; party: string; candidate: string | null; candidate_id: string | null; description: string; currency: string; original: string; additional: string; amount: string; settled: string; balance: string; recognised_on: string | null }>(db, sql`
    select v.id, v.ref, v.party_type, v.party_id, ${partyNameSql("v")} as party, (select concat_ws(' ', first_name, second_name, last_name) from candidates where id = v.candidate_id) as candidate, v.candidate_id, v.description, v.currency,
      v.agreed_amount as original, coalesce((select sum(j.delta) from obligation_adjustments j where j.obligation_id = v.id and j.kind = 'ADDITIONAL'), 0) as additional, v.amount, v.settled, v.balance, v.recognised_on
    from v_obligations v where v.direction = ${direction} and v.balance > 0 ${f.currency ? sql`and v.currency = ${f.currency}` : sql``} ${appFilter({ from: "", to: "", ...f }, "v.application_id")} order by v.currency, v.balance desc limit ${limit}`);
}
/** Payments marked as the agreed advance, confirmed in the period. They are part of "Received", never added to it. */
export const advancePayments = (f: Range & { currency?: string }) => rows<{ currency: string; amount: string; n: number }>(db, sql`
  select currency, sum(amount) as amount, count(*)::int as n from payments where status = 'CONFIRMED' and kind = 'PAYMENT' and is_advance and paid_on between ${f.from} and ${f.to} ${f.currency ? sql`and currency = ${f.currency}` : sql``} group by 1 order by 1`);
/** Per month or year: fees that became due, money received, and the part of it marked as advance. */
export const revenueByPeriod = (by: "month" | "year", f: Range & { currency?: string }) => rows<{ period: string; currency: string; fees: string; received: string; advances: string; refunds: string }>(db, sql`
  with fees as (select to_char(recognised_on, ${by === "month" ? "YYYY-MM" : "YYYY"}) as k, currency, sum(amount) as fees from v_obligations where direction = 'IN' and recognised_on between ${f.from} and ${f.to} ${f.currency ? sql`and currency = ${f.currency}` : sql``} group by 1, 2),
  cash as (select to_char(paid_on, ${by === "month" ? "YYYY-MM" : "YYYY"}) as k, currency, coalesce(sum(amount) filter (where direction = 'IN'), 0) as received, coalesce(sum(amount) filter (where direction = 'IN' and is_advance), 0) as advances, coalesce(sum(amount) filter (where kind = 'REFUND'), 0) as refunds
    from payments where status = 'CONFIRMED' and (direction = 'IN' or kind = 'REFUND') and paid_on between ${f.from} and ${f.to} ${f.currency ? sql`and currency = ${f.currency}` : sql``} group by 1, 2)
  select coalesce(f.k, c.k) as period, coalesce(f.currency, c.currency)::text as currency, coalesce(f.fees, 0) as fees, coalesce(c.received, 0) as received, coalesce(c.advances, 0) as advances, coalesce(c.refunds, 0) as refunds
  from fees f full join cash c on c.k = f.k and c.currency = f.currency order by 1, 2`);
/** Money received, per employee who entered it. */
export const receivedByStaff = (f: Range & { currency?: string; staffId?: string }) => rows<{ id: string; name: string; currency: string; n: number; confirmed: string; advances: string; waiting: string }>(db, sql`
  select u.id, u.name, p.currency::text as currency, count(*)::int as n, coalesce(sum(p.amount) filter (where p.status = 'CONFIRMED'), 0) as confirmed, coalesce(sum(p.amount) filter (where p.status = 'CONFIRMED' and p.is_advance), 0) as advances, coalesce(sum(p.amount) filter (where p.status = 'PENDING'), 0) as waiting
  from payments p join users u on u.id = p.entered_by where p.direction = 'IN' and p.kind = 'PAYMENT' and p.status in ('CONFIRMED','PENDING') and p.paid_on between ${f.from} and ${f.to} ${f.currency ? sql`and p.currency = ${f.currency}` : sql``} ${f.staffId ? sql`and p.entered_by = ${f.staffId}` : sql``}
  group by 1, 2, 3 order by 2, 3`);
/** Twelve months of money in and out, for the chart. */
export const monthly = (currency: string) => rows<{ month: string; received: string; paid: string }>(db, sql`
  select to_char(m, 'YYYY-MM') as month, coalesce(sum(p.amount) filter (where p.direction = 'IN'), 0) as received, coalesce(sum(p.amount) filter (where p.direction = 'OUT'), 0) as paid
  from generate_series(date_trunc('month', ${today()}::date) - interval '11 months', date_trunc('month', ${today()}::date), interval '1 month') m
  left join payments p on p.status = 'CONFIRMED' and p.currency = ${currency} and p.paid_on >= m::date and p.paid_on < (m + interval '1 month')::date group by m order by m`);

export async function financeOverview(c: Ctx) {
  need(c, "finance.view", "finance.costs");
  const at = async (k: "day" | "week" | "month" | "year") => cashFlow(rangeOf(k));
  const [day, week, month, year, pnlDay, pnlMonth, open, cash, pending, advances, installments, advDay, advWeek, advMonth, advYear] = await Promise.all([at("day"), at("week"), at("month"), at("year"), profitAndLoss(rangeOf("day")), profitAndLoss(rangeOf("month")), openBalances(), cashBalances(), pendingMoney(), advanceTotals(), installmentTotals(), advancePayments(rangeOf("day")), advancePayments(rangeOf("week")), advancePayments(rangeOf("month")), advancePayments(rangeOf("year"))]);
  return { day, week, month, year, pnlDay, pnlMonth, open, cash, pending, advances, installments, advancePaid: [advDay, advWeek, advMonth, advYear] };
}
/** The books must balance: every debit has its credit, and cash in the ledger equals the payments. */
export async function reconcile() {
  return rows<{ currency: string; receivable_ledger: string; receivable_open: string; payable_ledger: string; payable_open: string; cash_ledger: string; cash_payments: string }>(db, sql`
    with l as (select currency, debit_account as acc, amount from v_ledger union all select currency, credit_account, -amount from v_ledger),
    b as (select currency, coalesce(sum(amount) filter (where acc = 'RECEIVABLE'),0) as receivable_ledger, coalesce(-sum(amount) filter (where acc = 'PAYABLE'),0) as payable_ledger, coalesce(sum(amount) filter (where acc = 'CASH'),0) as cash_ledger from l group by currency),
    o as (select currency, coalesce(sum(case when recognised_on is null then -settled else balance end) filter (where direction='IN'),0) as ri, coalesce(sum(case when recognised_on is null then -settled else balance end) filter (where direction='OUT'),0) as po from v_obligations group by currency),
    u as (select currency, coalesce(sum(case when kind='PAYMENT' then unallocated else -unallocated end) filter (where (kind='PAYMENT') = (direction='IN')),0) as ui, coalesce(sum(case when kind='PAYMENT' then unallocated else -unallocated end) filter (where (kind='PAYMENT') = (direction='OUT')),0) as uo from v_payments where status='CONFIRMED' group by currency),
    c as (select currency, sum(case direction when 'IN' then amount else -amount end) as cash from payments where status='CONFIRMED' group by currency)
    select b.currency, b.receivable_ledger, coalesce(o.ri,0) - coalesce(u.ui,0) as receivable_open, b.payable_ledger, coalesce(o.po,0) - coalesce(u.uo,0) as payable_open, b.cash_ledger, coalesce(c.cash,0) as cash_payments
    from b left join o using (currency) left join u using (currency) left join c using (currency) order by 1`);
}

/* ---------- recruitment numbers ---------- */
export type PipelineFilter = { nationality?: string; destination?: string; professionId?: string; employerId?: string; agencyId?: string; recruiterId?: string; staffId?: string; stage?: string; from?: string; to?: string };
function pipelineWhere(c: Ctx, f: PipelineFilter): SQL {
  const w: SQL[] = [sql`k.status = 'ACTIVE'`];
  if (!can(c, "candidates.view_all")) w.push(sql`(k.assigned_to = ${c.user.id} or k.created_by = ${c.user.id} or a.assigned_to = ${c.user.id})`);
  if (f.nationality) w.push(sql`k.nationality = ${f.nationality}`);
  if (f.destination) w.push(sql`a.destination = ${f.destination}`);
  if (f.professionId) w.push(sql`coalesce(a.profession_id, k.main_profession_id) = ${f.professionId}`);
  if (f.employerId) w.push(sql`a.employer_id = ${f.employerId}`);
  if (f.agencyId) w.push(sql`coalesce(a.agency_id, k.agency_id) = ${f.agencyId}`);
  if (f.recruiterId) w.push(sql`coalesce(a.recruiter_id, k.recruiter_id) = ${f.recruiterId}`);
  if (f.staffId) w.push(sql`coalesce(a.assigned_to, k.assigned_to) = ${f.staffId}`);
  if (f.stage) w.push(sql`a.stage = ${f.stage}`);
  if (f.from) w.push(sql`coalesce(a.created_at, k.created_at) >= ${f.from}::date`);
  if (f.to) w.push(sql`coalesce(a.created_at, k.created_at) < ${f.to}::date + 1`);
  return sql.join(w, sql` and `);
}
/** People and applications are counted apart: one person can have several applications. */
export async function recruitmentStats(c: Ctx, f: PipelineFilter = {}) {
  needAny(c, "candidates.edit", "candidates.view_all", "applications.edit");
  const base = sql`from candidates k left join applications a on a.candidate_id = k.id where ${pipelineWhere(c, f)}`;
  const [[totals], byStage, byDestination, byNationality, [reviews]] = await Promise.all([
    rows<{ candidates: number; applications: number; without: number }>(db, sql`select count(distinct k.id)::int as candidates, count(a.id)::int as applications, count(distinct k.id) filter (where a.id is null)::int as without ${base}`),
    rows<{ stage: string; n: number }>(db, sql`select a.stage, count(*)::int as n ${base} and a.id is not null group by 1`),
    rows<{ code: string; n: number }>(db, sql`select a.destination as code, count(*)::int as n ${base} and a.id is not null group by 1 order by 2 desc`),
    rows<{ code: string; n: number }>(db, sql`select k.nationality as code, count(distinct k.id)::int as n ${base} and k.nationality is not null group by 1 order by 2 desc limit 12`),
    rows<{ approved: number; rejected: number; waiting: number }>(db, sql`
      with latest as (select distinct on (r.link_id, r.candidate_id) r.candidate_id, r.decision, r.handled_at from employer_reviews r where r.decision <> 'COMMENT' order by r.link_id, r.candidate_id, r.at desc)
      select count(distinct candidate_id) filter (where decision = 'APPROVED')::int as approved, count(distinct candidate_id) filter (where decision = 'REJECTED')::int as rejected, count(*) filter (where handled_at is null)::int as waiting
      from latest where candidate_id in (select k.id ${base})`),
  ]);
  return { ...totals, stages: Object.fromEntries(byStage.map((x) => [x.stage, x.n])) as Record<string, number>, byDestination, byNationality, reviews };
}
export async function staffPerformance(c: Ctx, f: Range) {
  if (!can(c, "reports.view")) need(c, "candidates.edit");
  const mine = can(c, "reports.view") ? sql`` : sql`and u.id = ${c.user.id}`;
  return rows<{ id: string; name: string; role: string; added: number; applications: number; moves: number; completed: number; tasks: number; overdue: number }>(db, sql`
    select u.id, u.name, u.role, (select count(*)::int from candidates k where k.created_by = u.id and k.created_at::date between ${f.from} and ${f.to}) as added,
      (select count(*)::int from applications a where a.assigned_to = u.id and a.created_at::date between ${f.from} and ${f.to}) as applications,
      (select count(*)::int from stage_history h where h.by_user = u.id and h.from_stage is not null and h.at::date between ${f.from} and ${f.to}) as moves,
      (select count(*)::int from applications a join stage_history h on h.application_id = a.id and h.to_stage = 'COMPLETED' where a.assigned_to = u.id and h.at::date between ${f.from} and ${f.to}) as completed,
      (select count(*)::int from tasks t where t.assigned_to = u.id and t.status = 'DONE' and t.done_at::date between ${f.from} and ${f.to}) as tasks,
      (select count(*)::int from tasks t where t.assigned_to = u.id and t.status = 'OPEN' and t.due_at < now()) as overdue
    from users u where u.status = 'ACTIVE' and u.role not in ('AGENCY_USER','EMPLOYER_USER','CANDIDATE_USER') ${mine} order by added desc, u.name`);
}
