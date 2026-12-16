// One reporting engine for the whole CRM. Every report is a module: the tables it reads, the fields it may show,
// the filters it accepts and who may open it. The screen preview, the PDF, the printout and the Excel file all come
// from the same Table, so two places can never show two different numbers.
import { and, asc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, s } from "@/db";
import type { Locale, T } from "@/i18n/core";
import * as L from "@/lib/labels";
import { CURRENCIES } from "@/lib/money";
import type { Permission } from "@/lib/perms";
import { countryName } from "@/ui/kit";
import { AppError, audit, can, forbidden, isUuid, today, type Ctx } from "./core";
import { rows } from "./finance";
import { dataset, mayReport, REPORTS, type Cell, type Params, type Table } from "./lists";
import { stageList } from "./people";
import { rangeOf } from "./reports";
import { candidateScope } from "./scope";

/* ---------- shapes ---------- */
type Kind = "text" | "num" | "cur" | "date" | "time" | "country" | "stage" | "map" | "bool" | "list";
export type Field = {
  key: string; label: string; expr: string; kind?: Kind; map?: Record<string, string>;
  /** Shown only to people with one of these permissions. */ need?: Permission[];
  /** Personal or private: never shown unless chosen on purpose, and the export is written in the activity log. */ sensitive?: boolean;
  /** Chosen when the report opens. */ def?: boolean; /** Rows can be grouped by it. */ group?: boolean; /** Totals are added up per group. */ total?: boolean;
};
type Opt = { v: string; l: string };
export type Filter = { key: string; label: string; kind: "select" | "multi" | "text" | "check"; options?: string; where: (v: string[]) => SQL | null };
export type Module = {
  key: string; title: string; section: Section; any: Permission[]; from: string; scoped?: boolean; where?: string;
  date?: { expr: string; label: string; timestamp?: boolean }; fields: Field[]; filters: Filter[]; sort: string; landscape?: boolean;
  /** Totals under the table, from the same rows. */ summary?: (r: Record<string, unknown>[], t: T, p: Params) => Promise<[string, string][]> | [string, string][];
  /** Shown on the report page under the title. */ hint?: string;
};
export type Section = "candidates" | "interviews" | "visa" | "employers" | "accounting" | "staff";
export type Spec = { module: string; params: Params };
export type ReportOut = Table & { filters: string[]; summary: [string, string][]; groups?: (string | null)[]; landscape: boolean; sensitive: boolean; module: string; by: string; at: string };

/* ---------- small helpers ---------- */
const list = (v: string[]) => sql.join(v.map((x) => sql`${x}`), sql`, `);
const uuids = (v: string[]) => v.filter(isUuid);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** The period a person chose. "Custom" uses the two dates; nothing chosen means no date limit. */
export function period(p: Params): { from: string; to: string; label: string } | null {
  const d = today();
  switch (p.period) {
    case "today": return { from: d, to: d, label: "Today" };
    case "tomorrow": return { from: plus(d, 1), to: plus(d, 1), label: "Tomorrow" };
    case "week": return { ...rangeOf("week"), label: "This week" };
    case "next7": return { from: d, to: plus(d, 6), label: "Next 7 days" };
    case "month": return { ...rangeOf("month"), label: "This month" };
    case "year": return { ...rangeOf("year"), label: "This year" };
    case "custom": return isDay(p.from) || isDay(p.to) ? { from: isDay(p.from) ? p.from! : "2000-01-01", to: isDay(p.to) ? p.to! : "2999-12-31", label: "" } : null;
    default: return null;
  }
}
const values = (p: Params, k: string) => (p[k] ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/* ---------- filters shared by several modules ---------- */
const F = {
  destination: (col: string): Filter => ({ key: "destination", label: "Destination", kind: "multi", options: "destinations", where: (v) => { const x = v.filter((c) => /^[A-Z]{2}$/.test(c)); return x.length ? sql`${sql.raw(col)} in (${list(x)})` : null; } }),
  nationality: (col: string): Filter => ({ key: "nationality", label: "Nationality", kind: "multi", options: "countries", where: (v) => { const x = v.filter((c) => /^[A-Z]{2}$/.test(c)); return x.length ? sql`${sql.raw(col)} in (${list(x)})` : null; } }),
  employer: (col: string): Filter => ({ key: "employerId", label: "Employer", kind: "multi", options: "employers", where: (v) => (uuids(v).length ? sql`${sql.raw(col)} in (${list(uuids(v))})` : null) }),
  profession: (col: string): Filter => ({ key: "professionId", label: "Profession", kind: "multi", options: "professions", where: (v) => (uuids(v).length ? sql`${sql.raw(col)} in (${list(uuids(v))})` : null) }),
  staff: (col: string): Filter => ({ key: "staffId", label: "Staff member", kind: "multi", options: "staff", where: (v) => (uuids(v).length ? sql`${sql.raw(col)} in (${list(uuids(v))})` : null) }),
  stage: (col: string): Filter => ({ key: "stage", label: "Recruitment status", kind: "multi", options: "stages", where: (v) => { const x = v.filter((c) => /^[A-Z_]{2,30}$/.test(c)); return x.length ? sql`${sql.raw(col)} in (${list(x)})` : null; } }),
  currency: (col: string): Filter => ({ key: "currency", label: "Currency", kind: "select", options: "currencies", where: (v) => { const x = v.filter((c) => (CURRENCIES as readonly string[]).includes(c)); return x.length ? sql`${sql.raw(col)}::text in (${list(x)})` : null; } }),
  text: (cols: string[]): Filter => ({ key: "q", label: "Search", kind: "text", where: (v) => (v[0]?.trim() ? sql`concat_ws(' ', ${sql.raw(cols.join(", "))}) ilike ${`%${v[0].trim().replace(/[%_\\]/g, "\\$&")}%`}` : null) }),
};
const name = (a: string) => `concat_ws(' ', ${a}.first_name, ${a}.second_name, ${a}.last_name)`;
const userName = (col: string) => `(select name from users where id = ${col})`;
const proc = (alias: string, kind: string) => `left join lateral (select x.status, x.happens_on, x.expires_on, x.reference, x.updated_at from procedures x where x.application_id = a.id and x.kind = '${kind}' order by x.updated_at desc limit 1) ${alias} on true`;
const PROC_FIELDS = (t: string) => `${t}.status`;

/* ---------- candidates and applications: the base of the custom report builder ---------- */
// One row per application. A candidate without an application still shows, once.
const PEOPLE_FROM = `candidates
  left join applications a on a.candidate_id = candidates.id
  left join jobs j on j.id = a.job_id
  left join employers e on e.id = a.employer_id
  left join stages st on st.code = a.stage
  left join professions pr on pr.id = coalesce(a.profession_id, candidates.main_profession_id)
  left join lateral (select i.starts_at, i.status, i.mode, i.location, i.note from interviews i where i.application_id = a.id order by (i.status in ('SCHEDULED','REQUESTED')) desc, i.starts_at desc nulls last limit 1) iv on true
  ${proc("wp", "WORK_PERMIT")} ${proc("em", "EMBASSY")} ${proc("vi", "VISA")} ${proc("tr", "TRAVEL")} ${proc("co", "CONTRACT")}`;
const PROCEDURE_STATES: Opt[] = [
  { v: "WORK_PERMIT:open", l: "Waiting for work permit" }, { v: "WORK_PERMIT:APPROVED", l: "Work permit approved" }, { v: "WORK_PERMIT:REJECTED", l: "Work permit rejected" },
  { v: "EMBASSY:open", l: "Waiting for embassy appointment" }, { v: "EMBASSY:DONE", l: "Embassy appointment done" },
  { v: "VISA:open", l: "Visa application in progress" }, { v: "VISA:APPROVED", l: "Visa approved" }, { v: "VISA:REJECTED", l: "Visa rejected" }, { v: "VISA:DONE", l: "Visa ready" },
  { v: "TRAVEL:open", l: "Ready to travel" }, { v: "TRAVEL:DONE", l: "Travel completed" }, { v: "CONTRACT:APPROVED", l: "Contract signed" },
];
const procedureFilter: Filter = {
  key: "procedure", label: "Work permit, visa and travel", kind: "multi", options: "procedures",
  where: (v) => {
    const parts = v.map((x) => /^(WORK_PERMIT|EMBASSY|VISA|TRAVEL|CONTRACT):(open|PREPARING|SUBMITTED|APPROVED|REJECTED|DONE)$/.exec(x)).filter((m): m is RegExpExecArray => !!m)
      .map(([, kind, st]) => sql`exists (select 1 from procedures x where x.application_id = a.id and x.kind = ${kind} and ${st === "open" ? sql`x.status in ('PREPARING','SUBMITTED')` : sql`x.status = ${st}`} and x.updated_at = (select max(y.updated_at) from procedures y where y.application_id = a.id and y.kind = ${kind}))`);
    return parts.length ? sql`(${sql.join(parts, sql` or `)})` : null;
  },
};
const interviewFilter: Filter = { key: "interview", label: "Interview", kind: "select", options: "interviewStates", where: (v) => {
  if (v[0] === "scheduled") return sql`iv.status in ('SCHEDULED','REQUESTED')`;
  if (v[0] === "passed") return sql`iv.status = 'PASSED'`;
  if (v[0] === "failed") return sql`iv.status = 'FAILED'`;
  if (v[0] === "noresult") return sql`iv.status = 'SCHEDULED' and iv.starts_at < now()`;
  return null;
} };
const candidatesModule: Module = {
  key: "candidates", title: "Candidates", section: "candidates", any: ["candidates.edit", "candidates.view_all"], from: PEOPLE_FROM, scoped: true, sort: "name", landscape: true,
  date: { expr: "candidates.created_at", label: "Registered between", timestamp: true },
  hint: "One line per application. A candidate without an application shows once. Your own filters, columns, sorting and grouping make the report you need.",
  fields: [
    { key: "ref", label: "Reference", expr: "candidates.ref", def: true },
    { key: "name", label: "Full name", expr: name("candidates"), def: true },
    { key: "nationality", label: "Nationality", expr: "candidates.nationality", kind: "country", def: true, group: true },
    { key: "dob", label: "Date of birth", expr: "candidates.date_of_birth", kind: "date", sensitive: true, need: ["documents.private"] },
    { key: "age", label: "Age", expr: "date_part('year', age(candidates.date_of_birth))", kind: "num" },
    { key: "phone", label: "Phone", expr: "candidates.phone", sensitive: true, need: ["comms.send", "candidates.view_all"] },
    { key: "email", label: "E-mail", expr: "candidates.email", sensitive: true, need: ["comms.send", "candidates.view_all"] },
    { key: "residence", label: "Country of residence", expr: "candidates.residence_country", kind: "country", group: true },
    { key: "profession", label: "Profession", expr: "pr.name", kind: "map", def: true, group: true },
    { key: "experience", label: "Years of experience", expr: "candidates.years_experience", kind: "num" },
    { key: "languages", label: "Languages", expr: "(select string_agg(upper(x->>'code'), ', ') from jsonb_array_elements(candidates.languages) x)" },
    { key: "destination", label: "Destination", expr: "a.destination", kind: "country", def: true, group: true },
    { key: "employer", label: "Employer", expr: "e.name", def: true, group: true, need: ["partners.view"] },
    { key: "job", label: "Job offer", expr: "j.title" },
    { key: "salary", label: "Salary", expr: "case when j.salary is not null then concat(j.salary_currency, ' ', to_char(j.salary, 'FM999G999G990D00')) end" },
    { key: "accommodation", label: "Accommodation", expr: "j.accommodation", kind: "bool" },
    { key: "meals", label: "Food allowance", expr: "j.meals", kind: "bool" },
    { key: "registered", label: "Registered on", expr: "(candidates.created_at at time zone 'Europe/Tirane')::date", kind: "date", group: true },
    { key: "stage", label: "Recruitment status", expr: "a.stage", kind: "stage", def: true, group: true },
    { key: "staff", label: "Responsible", expr: userName("coalesce(a.assigned_to, candidates.assigned_to)"), def: true, group: true },
    { key: "ivdate", label: "Interview date", expr: "(iv.starts_at at time zone 'Europe/Tirane')::date", kind: "date" },
    { key: "ivtime", label: "Interview time", expr: "to_char(iv.starts_at at time zone 'Europe/Tirane', 'HH24:MI')" },
    { key: "ivresult", label: "Interview result", expr: "iv.status", kind: "map", map: L.INT_STATUS },
    { key: "permit", label: "Work permit", expr: PROC_FIELDS("wp"), kind: "map", map: L.PROC_STATUS },
    { key: "visa", label: "Visa", expr: PROC_FIELDS("vi"), kind: "map", map: L.PROC_STATUS },
    { key: "embassy", label: "Embassy appointment", expr: "em.happens_on", kind: "date" },
    { key: "travel", label: "Travel", expr: PROC_FIELDS("tr"), kind: "map", map: L.PROC_STATUS },
    { key: "passport", label: "Passport number", expr: "candidates.passport_no", sensitive: true, need: ["documents.private"] },
    { key: "balance", label: "Balance", expr: "(select string_agg(v.currency || ' ' || to_char(v.balance, 'FM999G999G990D00'), '; ') from (select currency, sum(balance) as balance from v_obligations o where o.candidate_id = candidates.id and o.party_type = 'CANDIDATE' and o.direction = 'IN' and o.status = 'ACTIVE' group by currency) v)", sensitive: true, need: ["finance.view"] },
    { key: "notes", label: "Notes", expr: "candidates.notes", sensitive: true, need: ["documents.private"] },
  ],
  filters: [
    F.text(["candidates.ref", "candidates.first_name", "candidates.last_name", "candidates.phone", "candidates.email"]),
    F.stage("a.stage"), procedureFilter, interviewFilter,
    F.nationality("candidates.nationality"), F.destination("a.destination"), F.profession("coalesce(a.profession_id, candidates.main_profession_id)"), F.employer("a.employer_id"), F.staff("coalesce(a.assigned_to, candidates.assigned_to)"),
    { key: "archived", label: "Include archived candidates", kind: "check", where: () => null },
    { key: "test", label: "Include test data", kind: "check", where: () => null },
  ],
  summary: (r, t) => {
    const people = new Set(r.map((x) => x.__id)).size, apps = r.filter((x) => x.__app).length;
    return [[t("Candidates"), String(people)], [t("Applications"), String(apps)]];
  },
};

/* ---------- interviews ---------- */
const interviewsModule: Module = {
  key: "interviews", title: "Interview schedule", section: "interviews", any: ["candidates.edit", "candidates.view_all"], scoped: true, sort: "when", landscape: true,
  from: `interviews i join applications a on a.id = i.application_id join candidates on candidates.id = a.candidate_id left join employers e on e.id = a.employer_id left join jobs j on j.id = a.job_id left join professions pr on pr.id = coalesce(a.profession_id, candidates.main_profession_id)`,
  date: { expr: "i.starts_at", label: "Interview date", timestamp: true },
  hint: "Organised by interview time. Times are in Tirana time.",
  fields: [
    { key: "when", label: "Date and time", expr: "to_char(i.starts_at at time zone 'Europe/Tirane', 'YYYY-MM-DD HH24:MI')", def: true },
    { key: "day", label: "Interview date", expr: "(i.starts_at at time zone 'Europe/Tirane')::date", kind: "date", group: true },
    { key: "time", label: "Interview time", expr: "to_char(i.starts_at at time zone 'Europe/Tirane', 'HH24:MI')" },
    { key: "name", label: "Candidate", expr: name("candidates"), def: true },
    { key: "ref", label: "Reference", expr: "candidates.ref", def: true },
    { key: "profession", label: "Profession", expr: "pr.name", kind: "map", def: true, group: true },
    { key: "nationality", label: "Nationality", expr: "candidates.nationality", kind: "country", def: true, group: true },
    { key: "employer", label: "Employer", expr: "e.name", def: true, group: true, need: ["partners.view"] },
    { key: "job", label: "Job offer", expr: "j.title" },
    { key: "mode", label: "Interview method", expr: "i.mode", kind: "map", map: L.INT_MODE, def: true },
    { key: "location", label: "Place or meeting link", expr: "i.location", def: true },
    { key: "staff", label: "Recruiter", expr: userName("coalesce(a.assigned_to, candidates.assigned_to)"), def: true, group: true },
    { key: "contact", label: "Employer contact", expr: "concat_ws(' · ', e.contact_person, e.phone, e.email)", sensitive: true, need: ["partners.view"] },
    { key: "status", label: "Interview status", expr: "i.status", kind: "map", map: L.INT_STATUS, def: true, group: true },
    { key: "moved", label: "Rescheduled", expr: "i.rescheduled", kind: "num" },
    { key: "note", label: "Interview notes", expr: "i.note", sensitive: true, need: ["candidates.view_all", "applications.edit"] },
  ],
  filters: [
    { key: "status", label: "Interview status", kind: "multi", options: "interviewStatus", where: (v) => { const x = v.filter((s) => s in L.INT_STATUS); return x.length ? sql`i.status in (${list(x)})` : null; } },
    { key: "noresult", label: "Only interviews without a result", kind: "check", where: (v) => (v[0] ? sql`i.status = 'SCHEDULED' and i.starts_at < now()` : null) },
    F.employer("a.employer_id"), F.profession("coalesce(a.profession_id, candidates.main_profession_id)"), F.staff("coalesce(a.assigned_to, candidates.assigned_to)"), F.destination("a.destination"),
  ],
  summary: (r, t) => {
    const n = (f: (x: Record<string, unknown>) => boolean) => String(r.filter(f).length), st = (x: Record<string, unknown>) => String(x.__status);
    return [[t("Total interviews"), String(r.length)], [t("Completed"), n((x) => ["PASSED", "FAILED"].includes(st(x)))], [t("Pending"), n((x) => ["SCHEDULED", "REQUESTED"].includes(st(x)))], [t("Cancelled"), n((x) => st(x) === "CANCELLED")], [t("Rescheduled"), n((x) => Number(x.__moved) > 0)], [t("No result yet"), n((x) => st(x) === "SCHEDULED" && !!x.__past)]];
  },
};

/* ---------- work permit, embassy, visa, travel ---------- */
const NEXT = `case
  when p.kind = 'WORK_PERMIT' and p.status in ('PREPARING','SUBMITTED') then 'Follow the work permit'
  when p.kind = 'WORK_PERMIT' and p.status = 'APPROVED' then 'Book the embassy appointment'
  when p.kind = 'EMBASSY' and p.status in ('PREPARING','SUBMITTED') then 'Prepare the embassy appointment'
  when p.kind = 'EMBASSY' then 'Submit the visa application'
  when p.kind = 'VISA' and p.status in ('PREPARING','SUBMITTED') then 'Follow the visa decision'
  when p.kind = 'VISA' and p.status in ('APPROVED','DONE') then 'Arrange the travel'
  when p.status = 'REJECTED' then 'Talk to the candidate about the refusal'
  when p.kind = 'TRAVEL' and p.status <> 'DONE' then 'Confirm the travel date'
  when p.kind = 'CONTRACT' and p.status in ('PREPARING','SUBMITTED') then 'Get the contract signed'
  else '' end`;
const proceduresModule: Module = {
  key: "procedures", title: "Work permits, visas and travel", section: "visa", any: ["candidates.edit", "candidates.view_all"], scoped: true, sort: "name", landscape: true,
  from: `procedures p join applications a on a.id = p.application_id join candidates on candidates.id = a.candidate_id left join employers e on e.id = a.employer_id left join professions pr on pr.id = coalesce(a.profession_id, candidates.main_profession_id)`,
  // the latest step of each kind for each application, so an old refusal is not shown after a new application of the same kind
  where: "p.updated_at = (select max(y.updated_at) from procedures y where y.application_id = p.application_id and y.kind = p.kind)",
  date: { expr: "coalesce(p.happens_on, (p.updated_at at time zone 'Europe/Tirane')::date)", label: "Date" },
  fields: [
    { key: "name", label: "Candidate", expr: name("candidates"), def: true },
    { key: "ref", label: "Reference", expr: "candidates.ref", def: true },
    { key: "nationality", label: "Nationality", expr: "candidates.nationality", kind: "country", def: true, group: true },
    { key: "profession", label: "Profession", expr: "pr.name", kind: "map", def: true, group: true },
    { key: "destination", label: "Destination", expr: "a.destination", kind: "country", def: true, group: true },
    { key: "employer", label: "Employer", expr: "e.name", def: true, group: true, need: ["partners.view"] },
    { key: "staff", label: "Responsible", expr: userName("coalesce(a.assigned_to, candidates.assigned_to)"), def: true, group: true },
    { key: "kind", label: "Step", expr: "p.kind", kind: "map", map: L.PROC, def: true, group: true },
    { key: "status", label: "Current status", expr: "p.status", kind: "map", map: L.PROC_STATUS, def: true, group: true },
    { key: "stage", label: "Recruitment status", expr: "a.stage", kind: "stage" },
    { key: "updated", label: "Last change", expr: "(p.updated_at at time zone 'Europe/Tirane')::date", kind: "date", def: true },
    { key: "on", label: "Appointment or decision date", expr: "p.happens_on", kind: "date", def: true },
    { key: "expires", label: "Expiry date", expr: "p.expires_on", kind: "date", def: true },
    { key: "reference", label: "File number", expr: "p.reference" },
    { key: "next", label: "Next action", expr: NEXT, kind: "map", def: true },
    { key: "note", label: "Notes", expr: "p.note", sensitive: true, need: ["candidates.view_all"] },
  ],
  filters: [
    { key: "kind", label: "Step", kind: "multi", options: "procedureKinds", where: (v) => { const x = v.filter((s) => s in L.PROC); return x.length ? sql`p.kind in (${list(x)})` : null; } },
    { key: "status", label: "Current status", kind: "multi", options: "procedureStatus", where: (v) => { const x = v.filter((s) => s in L.PROC_STATUS); return x.length ? sql`p.status in (${list(x)})` : null; } },
    F.destination("a.destination"), F.employer("a.employer_id"), F.profession("coalesce(a.profession_id, candidates.main_profession_id)"), F.staff("coalesce(a.assigned_to, candidates.assigned_to)"), F.nationality("candidates.nationality"),
  ],
  summary: (r, t) => [[t("Total"), String(r.length)]],
};

/* ---------- employers ---------- */
const reached = (codes: string) => `(select count(distinct a2.id)::int from applications a2 join stage_history h on h.application_id = a2.id where a2.employer_id = e.id and h.to_stage in (${codes}) and h.at::date between $FROM and $TO)`;
const employersModule: Module = {
  key: "employers", title: "Employer recruitment report", section: "employers", any: ["partners.view"], sort: "name", landscape: true,
  from: "employers e", where: "e.status <> 'ARCHIVED'",
  hint: "Counts are for the chosen period: how many applications reached each step in that time. Open vacancies and workers now are counted today.",
  fields: [
    { key: "name", label: "Employer", expr: "e.name", def: true },
    { key: "country", label: "Country", expr: "e.country_code", kind: "country", group: true },
    { key: "contact", label: "Contact", expr: "concat_ws(' · ', e.contact_person, e.phone, e.email)", sensitive: true, need: ["partners.edit"] },
    { key: "jobs", label: "Positions requested", expr: "(select string_agg(j.title || ' (' || j.workers || ')', ', ') from jobs j where j.employer_id = e.id and j.status in ('REQUESTED','OPEN','ON_HOLD'))", def: true },
    { key: "submitted", label: "Submitted", expr: reached("'SUBMITTED'"), kind: "num", def: true, total: true },
    { key: "approved", label: "Approved", expr: reached("'EMPLOYER_APPROVED'"), kind: "num", def: true, total: true },
    { key: "rejected", label: "Rejected", expr: reached("'REJECTED'"), kind: "num", def: true, total: true },
    { key: "interviews", label: "Interviews", expr: "(select count(*)::int from interviews i join applications a2 on a2.id = i.application_id where a2.employer_id = e.id and (i.starts_at at time zone 'Europe/Tirane')::date between $FROM and $TO)", kind: "num", def: true, total: true },
    { key: "permits", label: "Work permits approved", expr: "(select count(*)::int from procedures p join applications a2 on a2.id = p.application_id where a2.employer_id = e.id and p.kind = 'WORK_PERMIT' and p.status in ('APPROVED','DONE') and (p.updated_at at time zone 'Europe/Tirane')::date between $FROM and $TO)", kind: "num", def: true, total: true },
    { key: "visas", label: "Visas approved", expr: "(select count(*)::int from procedures p join applications a2 on a2.id = p.application_id where a2.employer_id = e.id and p.kind = 'VISA' and p.status in ('APPROVED','DONE') and (p.updated_at at time zone 'Europe/Tirane')::date between $FROM and $TO)", kind: "num", def: true, total: true },
    { key: "working", label: "Working now", expr: "(select count(*)::int from applications a2 where a2.employer_id = e.id and a2.stage in ('ARRIVED','COMPLETED'))", kind: "num", def: true, total: true },
    { key: "open", label: "Open vacancies", expr: "(select coalesce(sum(greatest(j.workers - (select count(*) from applications a3 where a3.job_id = j.id and a3.stage in ('OFFER','CONTRACT_PREPARED','CONTRACT_SIGNED','WORK_PERMIT','EMBASSY','VISA_APPLICATION','VISA_APPROVED','TRAVEL','ARRIVED','COMPLETED')), 0)), 0)::int from jobs j where j.employer_id = e.id and j.status = 'OPEN')", kind: "num", def: true, total: true },
    { key: "active", label: "In progress now", expr: "(select count(*)::int from applications a2 where a2.employer_id = e.id and a2.stage not in ('REJECTED','CANCELLED','COMPLETED','ARRIVED'))", kind: "num", total: true },
  ],
  filters: [F.employer("e.id"), { key: "country", label: "Country", kind: "multi", options: "countries", where: (v) => { const x = v.filter((c) => /^[A-Z]{2}$/.test(c)); return x.length ? sql`e.country_code in (${list(x)})` : null; } }],
};

/* ---------- professions ---------- */
const count = (cond: string) => `count(distinct a.id) filter (where ${cond})::int`;
const professionsModule: Module = {
  key: "professions", title: "Candidates by profession", section: "employers", any: ["candidates.view_all", "reports.view"], sort: "name", scoped: true,
  from: `professions pr join applications a on a.profession_id = pr.id or (a.profession_id is null and exists (select 1 from candidates c2 where c2.id = a.candidate_id and c2.main_profession_id = pr.id)) join candidates on candidates.id = a.candidate_id`,
  date: { expr: "a.created_at", label: "Application made between", timestamp: true },
  hint: "One line per profession. Each application counts once, in its current status.",
  fields: [
    { key: "name", label: "Profession", expr: "pr.name", kind: "map", def: true },
    { key: "candidates", label: "Candidates", expr: "count(distinct candidates.id)::int", kind: "num", def: true, total: true },
    { key: "apps", label: "Applications", expr: "count(distinct a.id)::int", kind: "num", def: true, total: true },
    { key: "early", label: "Preparing the file", expr: count("a.stage in ('NEW','DOCS_REQUIRED','DOCS_RECEIVED','INTERNAL_REVIEW','READY','MISSING_INFO')"), kind: "num", def: true, total: true },
    { key: "employer", label: "With the employer", expr: count("a.stage in ('SUBMITTED','EMPLOYER_REVIEW','SHORTLISTED','EMPLOYER_APPROVED','INTERVIEW','INTERVIEW_PASSED','OFFER')"), kind: "num", def: true, total: true },
    { key: "papers", label: "Contract, permit and visa", expr: count("a.stage in ('CONTRACT_PREPARED','CONTRACT_SIGNED','WORK_PERMIT','EMBASSY','VISA_APPLICATION','VISA_APPROVED')"), kind: "num", def: true, total: true },
    { key: "travel", label: "Travel and arrived", expr: count("a.stage in ('TRAVEL','ARRIVED','COMPLETED')"), kind: "num", def: true, total: true },
    { key: "stopped", label: "Rejected, cancelled or on hold", expr: count("a.stage in ('REJECTED','CANCELLED','ON_HOLD')"), kind: "num", def: true, total: true },
  ],
  filters: [F.employer("a.employer_id"), F.destination("a.destination"), F.profession("pr.id"), F.nationality("candidates.nationality")],
};

/* ---------- money: one candidate per line ---------- */
const moneyOf = `(select o.candidate_id, o.currency, sum(o.agreed_amount) as original,
    coalesce(sum((select sum(j.delta) from obligation_adjustments j where j.obligation_id = o.id and j.kind = 'ADDITIONAL')), 0) as additional,
    sum(v.amount) as total, sum(v.settled) as paid, sum(v.balance) as balance, sum(v.pending) as pending,
    coalesce(sum((select sum(l.amount) from allocations l join payments x on x.id = l.payment_id where l.obligation_id = o.id and x.status = 'CONFIRMED' and x.kind = 'PAYMENT' and (x.is_advance or x.pay_type = 'ADVANCE'))), 0) as advance,
    coalesce(sum((select sum(l.amount) from allocations l join payments x on x.id = l.payment_id where l.obligation_id = o.id and x.status = 'CONFIRMED' and x.kind = 'PAYMENT' and x.pay_type = 'INSTALLMENT')), 0) as installments
  from obligations o join v_obligations v on v.id = o.id where o.party_type = 'CANDIDATE' and o.direction = 'IN' and o.status = 'ACTIVE' and o.mode = 'PAID' group by 1, 2) m`;
const candidateMoneyModule: Module = {
  key: "candidate-money", title: "Candidate financial report", section: "accounting", any: ["finance.view"], scoped: true, sort: "name", landscape: true,
  from: `${moneyOf} join candidates on candidates.id = m.candidate_id`,
  hint: "Each currency is a separate line. Only confirmed money counts as paid.",
  fields: [
    { key: "name", label: "Candidate", expr: name("candidates"), def: true },
    { key: "ref", label: "Reference", expr: "candidates.ref", def: true },
    { key: "currency", label: "Currency", expr: "m.currency", def: true, group: true },
    { key: "original", label: "Original agreed amount", expr: "m.original", kind: "cur", def: true, total: true },
    { key: "additional", label: "Additional charges", expr: "m.additional", kind: "cur", def: true, total: true },
    { key: "total", label: "Updated total amount", expr: "m.total", kind: "cur", def: true, total: true },
    { key: "advance", label: "Advance payments", expr: "m.advance", kind: "cur", def: true, total: true },
    { key: "installments", label: "Installment payments", expr: "m.installments", kind: "cur", def: true, total: true },
    { key: "paid", label: "Total received", expr: "m.paid", kind: "cur", def: true, total: true },
    { key: "pending", label: "Waiting for confirmation", expr: "m.pending", kind: "cur", total: true },
    { key: "balance", label: "Remaining balance", expr: "m.balance", kind: "cur", def: true, total: true },
    { key: "status", label: "Payment status", expr: "case when m.balance < 0 then 'Overpaid' when m.balance = 0 then 'Fully paid' when m.paid > 0 then 'Partially paid' else 'Unpaid' end", kind: "map", def: true, group: true },
    { key: "staff", label: "Responsible", expr: userName("candidates.assigned_to"), group: true },
  ],
  filters: [F.currency("m.currency"), { key: "open", label: "Only with a remaining balance", kind: "check", where: (v) => (v[0] ? sql`m.balance > 0` : null) }, F.nationality("candidates.nationality"), F.staff("candidates.assigned_to")],
};
/* ---------- money: additional charges ---------- */
const additionsModule: Module = {
  key: "additional-charges", title: "Additional charges", section: "accounting", any: ["finance.view"], sort: "on",
  from: "obligation_adjustments j join obligations o on o.id = j.obligation_id left join candidates on candidates.id = o.candidate_id", where: "j.kind = 'ADDITIONAL'",
  date: { expr: "j.effective_on", label: "Date" },
  fields: [
    { key: "on", label: "Date", expr: "j.effective_on", kind: "date", def: true },
    { key: "name", label: "Candidate", expr: name("candidates"), def: true },
    { key: "ref", label: "Reference", expr: "candidates.ref", def: true },
    { key: "for", label: "For", expr: "o.ref || ' · ' || o.description", def: true },
    { key: "reason", label: "Reason", expr: "j.reason", def: true },
    { key: "kind", label: "Type", expr: "case when j.reverses is null then 'Additional amount' else 'Additional amount taken back' end", kind: "map", def: true },
    { key: "currency", label: "Currency", expr: "o.currency", def: true, group: true },
    { key: "amount", label: "Amount", expr: "j.delta", kind: "cur", def: true, total: true },
    { key: "by", label: "Recorded by", expr: userName("j.created_by"), def: true, group: true },
  ],
  filters: [F.currency("o.currency")],
};
/* ---------- money: payments, the base of cash, bank, advance, installment and receipt reports ---------- */
const paymentsModule: Module = {
  key: "money-in", title: "Payments received", section: "accounting", any: ["finance.view"], sort: "on", landscape: true,
  from: "payments x join accounts ac on ac.id = x.account_id", where: "x.direction = 'IN' and x.kind = 'PAYMENT'",
  date: { expr: "x.paid_on", label: "Payment date" },
  fields: [
    { key: "on", label: "Date", expr: "x.paid_on", kind: "date", def: true, group: true },
    { key: "number", label: "Number", expr: "x.number", def: true },
    { key: "receipt", label: "Receipt", expr: "x.receipt_no", def: true },
    { key: "party", label: "Received from", expr: "(CASE x.party_type WHEN 'CANDIDATE' THEN (SELECT concat_ws(' ', first_name, last_name) || ' · ' || ref FROM candidates WHERE id = x.party_id) WHEN 'AGENCY' THEN (SELECT name FROM agencies WHERE id = x.party_id) WHEN 'EMPLOYER' THEN (SELECT name FROM employers WHERE id = x.party_id) WHEN 'SUPPLIER' THEN (SELECT name FROM recruiters WHERE id = x.party_id) ELSE x.party_label END)", def: true },
    { key: "partyType", label: "Paid by", expr: "x.party_type", kind: "map", map: L.PARTY, def: true, group: true },
    { key: "type", label: "Payment type", expr: "coalesce(x.pay_type, case when x.is_advance then 'ADVANCE' end)", kind: "map", map: { ADVANCE: "Advance", INSTALLMENT: "Installment", ADDITIONAL: "Additional payment" }, def: true, group: true },
    { key: "method", label: "Method", expr: "x.method", kind: "map", map: L.METHOD, def: true, group: true },
    { key: "account", label: "Cash box or bank account", expr: "ac.name", group: true },
    { key: "bankref", label: "Bank reference", expr: "x.bank_ref" },
    { key: "currency", label: "Currency", expr: "x.currency", def: true, group: true },
    { key: "amount", label: "Amount", expr: "x.amount", kind: "cur", def: true, total: true },
    { key: "status", label: "Status", expr: "x.status", kind: "map", map: L.MONEY_STATUS, def: true, group: true },
    { key: "by", label: "Received by", expr: userName("coalesce(x.collected_by, x.entered_by)"), def: true, group: true },
    { key: "note", label: "Note", expr: "x.note" },
  ],
  filters: [
    F.currency("x.currency"),
    { key: "method", label: "Method", kind: "multi", options: "methods", where: (v) => { const x = v.filter((m) => m in L.METHOD); return x.length ? sql`x.method in (${list(x)})` : null; } },
    { key: "partyType", label: "Paid by", kind: "multi", options: "parties", where: (v) => { const x = v.filter((m) => m in L.PARTY); return x.length ? sql`x.party_type in (${list(x)})` : null; } },
    { key: "type", label: "Payment type", kind: "multi", options: "payTypes", where: (v) => { const x = v.filter((m) => ["ADVANCE", "INSTALLMENT", "ADDITIONAL"].includes(m)); return x.length ? sql`coalesce(x.pay_type, case when x.is_advance then 'ADVANCE' end) in (${list(x)})` : null; } },
    { key: "status", label: "Status", kind: "multi", options: "moneyStatus", where: (v) => { const x = v.filter((m) => m in L.MONEY_STATUS); return x.length ? sql`x.status in (${list(x)})` : null; } },
    { key: "receipt", label: "Only with a receipt", kind: "check", where: (v) => (v[0] ? sql`x.receipt_no is not null` : null) },
    F.staff("coalesce(x.collected_by, x.entered_by)"),
  ],
  summary: (r, t) => {
    const by: Record<string, number> = {};
    for (const x of r) if (x.__status === "CONFIRMED") by[String(x.__cur)] = (by[String(x.__cur)] ?? 0) + Number(x.__amount);
    return Object.entries(by).map(([c, v]) => [`${t("Confirmed")} ${c}`, v.toLocaleString("en", { minimumFractionDigits: 2 })]);
  },
};
/* ---------- the company in one table, per currency ---------- */
const companyModule: Module = {
  key: "company-finance", title: "Company financial report", section: "accounting", any: ["finance.costs"], sort: "currency",
  from: "(select unnest(array['EUR','ALL','TND','USD','CAD']) as currency) c",
  hint: "Each currency stands alone; amounts in different currencies are never added together. Income is counted when it became due, not when it was paid.",
  fields: [
    { key: "currency", label: "Currency", expr: "c.currency", def: true },
    { key: "invoiced", label: "Invoiced", expr: "(select coalesce(sum(case i.type when 'CREDIT_NOTE' then -l.amount else l.amount end), 0) from invoices i join invoice_lines l on l.invoice_id = i.id where i.status = 'ISSUED' and i.type in ('INVOICE','CREDIT_NOTE') and i.currency::text = c.currency and i.issue_date between $FROM and $TO)", kind: "cur", def: true },
    { key: "earned", label: "Income that became due", expr: "(select coalesce(sum(amount), 0) from v_ledger where currency::text = c.currency and direction = 'IN' and source in ('OBLIGATION','ADJUSTMENT') and day between $FROM and $TO)", kind: "cur", def: true },
    { key: "received", label: "Money received", expr: "(select coalesce(sum(case kind when 'PAYMENT' then amount else -amount end), 0) from payments where status = 'CONFIRMED' and direction = 'IN' and currency::text = c.currency and paid_on between $FROM and $TO)", kind: "cur", def: true },
    { key: "open", label: "Still owed to us (today)", expr: "(select coalesce(sum(balance), 0) from v_obligations where direction = 'IN' and status = 'ACTIVE' and balance > 0 and currency::text = c.currency)", kind: "cur", def: true },
    { key: "costs", label: "Recruitment costs", expr: "(select coalesce(sum(amount), 0) from v_ledger where currency::text = c.currency and direction = 'OUT' and category = 'RECRUITMENT_COST' and source in ('OBLIGATION','ADJUSTMENT') and day between $FROM and $TO)", kind: "cur", def: true },
    { key: "expenses", label: "Office expenses", expr: "(select coalesce(sum(amount), 0) from v_ledger where currency::text = c.currency and direction = 'OUT' and category = 'EXPENSE' and source in ('OBLIGATION','ADJUSTMENT') and day between $FROM and $TO)", kind: "cur", def: true },
    { key: "salaries", label: "Salaries", expr: "(select coalesce(sum(pi.base + pi.bonus - pi.deduction), 0) from payroll_items pi join payroll_runs r on r.id = pi.run_id where pi.currency::text = c.currency and (r.month || '-01')::date between date_trunc('month', $FROM::date) and $TO)", kind: "cur", def: true },
    { key: "commissions", label: "Commissions", expr: "(select coalesce(sum(pi.commission), 0) from payroll_items pi join payroll_runs r on r.id = pi.run_id where pi.currency::text = c.currency and (r.month || '-01')::date between date_trunc('month', $FROM::date) and $TO)", kind: "cur", def: true },
    { key: "gross", label: "Gross profit", expr: "(select coalesce(sum(case when direction = 'IN' then amount when category = 'RECRUITMENT_COST' then -amount else 0 end), 0) from v_ledger where currency::text = c.currency and source in ('OBLIGATION','ADJUSTMENT') and day between $FROM and $TO)", kind: "cur", def: true },
    { key: "net", label: "Net profit", expr: "(select coalesce(sum(case when direction = 'IN' then amount else -amount end), 0) from v_ledger where currency::text = c.currency and source in ('OBLIGATION','ADJUSTMENT') and day between $FROM and $TO)", kind: "cur", def: true },
  ],
  filters: [F.currency("c.currency")],
};
/* ---------- staff ---------- */
const inRange = (col: string) => `${col} between $FROM and $TO`;
const staffModule: Module = {
  key: "staff-performance", title: "Staff performance", section: "staff", any: ["reports.view"], sort: "name", landscape: true,
  from: "users u", where: "u.status = 'ACTIVE' and u.role not in ('AGENCY_USER','EMPLOYER_USER','CANDIDATE_USER')",
  hint: "Revenue counts for the person responsible for the application, when the amount became due. Money stays separate per currency.",
  fields: [
    { key: "name", label: "Employee", expr: "u.name", def: true },
    { key: "role", label: "Role", expr: "u.role", kind: "map", map: L.ROLE, group: true },
    { key: "registered", label: "Candidates registered", expr: `(select count(*)::int from candidates k where k.created_by = u.id and ${inRange("(k.created_at at time zone 'Europe/Tirane')::date")})`, kind: "num", def: true, total: true },
    { key: "assigned", label: "Candidates assigned now", expr: "(select count(*)::int from candidates k where k.assigned_to = u.id and k.status = 'ACTIVE')", kind: "num", def: true, total: true },
    { key: "submitted", label: "Submitted to employers", expr: `(select count(distinct h.application_id)::int from stage_history h join applications a on a.id = h.application_id where a.assigned_to = u.id and h.to_stage = 'SUBMITTED' and ${inRange("h.at::date")})`, kind: "num", def: true, total: true },
    { key: "approved", label: "Employer approvals", expr: `(select count(distinct h.application_id)::int from stage_history h join applications a on a.id = h.application_id where a.assigned_to = u.id and h.to_stage = 'EMPLOYER_APPROVED' and ${inRange("h.at::date")})`, kind: "num", def: true, total: true },
    { key: "interviews", label: "Interviews arranged", expr: `(select count(*)::int from interviews i where i.created_by = u.id and ${inRange("(i.created_at at time zone 'Europe/Tirane')::date")})`, kind: "num", def: true, total: true },
    { key: "visas", label: "Visa approvals", expr: `(select count(*)::int from procedures p join applications a on a.id = p.application_id where a.assigned_to = u.id and p.kind = 'VISA' and p.status in ('APPROVED','DONE') and ${inRange("(p.updated_at at time zone 'Europe/Tirane')::date")})`, kind: "num", def: true, total: true },
    { key: "completed", label: "Completed cases", expr: `(select count(distinct h.application_id)::int from stage_history h join applications a on a.id = h.application_id where a.assigned_to = u.id and h.to_stage = 'COMPLETED' and ${inRange("h.at::date")})`, kind: "num", def: true, total: true },
    { key: "payments", label: "Payments recorded", expr: `(select count(*)::int from payments x where x.entered_by = u.id and x.direction = 'IN' and ${inRange("x.paid_on")})`, kind: "num", def: true, total: true },
    { key: "received", label: "Money received", expr: `(select string_agg(cur || ' ' || to_char(s, 'FM999G999G990D00'), '; ' order by cur) from (select x.currency::text as cur, sum(x.amount) as s from payments x where coalesce(x.collected_by, x.entered_by) = u.id and x.direction = 'IN' and x.kind = 'PAYMENT' and x.status = 'CONFIRMED' and ${inRange("x.paid_on")} group by 1) q)`, need: ["finance.view"], def: true },
    { key: "revenue", label: "Revenue of their applications", expr: `(select string_agg(cur || ' ' || to_char(s, 'FM999G999G990D00'), '; ' order by cur) from (select g.currency::text as cur, sum(g.amount) as s from v_ledger g join applications a on a.id = g.application_id where a.assigned_to = u.id and g.direction = 'IN' and g.source in ('OBLIGATION','ADJUSTMENT') and ${inRange("g.day")} group by 1) q)`, need: ["finance.view"], def: true },
    { key: "open", label: "Balances still owed (today)", expr: `(select string_agg(cur || ' ' || to_char(s, 'FM999G999G990D00'), '; ' order by cur) from (select v.currency::text as cur, sum(v.balance) as s from v_obligations v join applications a on a.id = v.application_id where a.assigned_to = u.id and v.direction = 'IN' and v.status = 'ACTIVE' and v.balance > 0 group by 1) q)`, need: ["finance.view"], def: true },
    { key: "commission", label: "Commission", expr: `(select string_agg(cur || ' ' || to_char(s, 'FM999G999G990D00'), '; ' order by cur) from (select pi.currency::text as cur, sum(pi.commission) as s from payroll_items pi join payroll_runs r on r.id = pi.run_id where pi.user_id = u.id and (r.month || '-01')::date between date_trunc('month', $FROM::date) and $TO group by 1) q)`, need: ["payroll.manage"], def: true },
  ],
  filters: [{ key: "staffId", label: "Employee", kind: "multi", options: "staff", where: (v) => (uuids(v).length ? sql`u.id in (${list(uuids(v))})` : null) }],
};

export const MODULES: Module[] = [candidatesModule, interviewsModule, proceduresModule, employersModule, professionsModule, candidateMoneyModule, paymentsModule, additionsModule, companyModule, staffModule];
const byKey = new Map(MODULES.map((m) => [m.key, m]));
export const moduleOf = (k: string) => byKey.get(k);
export const mayOpen = (c: Ctx, m: Module) => c.staff && m.any.some((p) => can(c, p));
/** Fields this person may choose. */
export const fieldsFor = (c: Ctx, m: Module) => m.fields.filter((f) => !f.need || f.need.some((p) => can(c, p)));

/* ---------- the ready-made reports of the report centre: every one is a module with filters ---------- */
export type Preset = { id: string; section: Section; title: string; module: string; params: Params };
export const PRESETS: Preset[] = [
  { id: "all-candidates", section: "candidates", title: "All candidates", module: "candidates", params: {} },
  { id: "new", section: "candidates", title: "New candidates", module: "candidates", params: { stage: "NEW" } },
  { id: "missing-docs", section: "candidates", title: "Missing documents", module: "candidates", params: { stage: "DOCS_REQUIRED,MISSING_INFO" } },
  { id: "docs-done", section: "candidates", title: "Documents completed", module: "candidates", params: { stage: "DOCS_RECEIVED,READY" } },
  { id: "review", section: "candidates", title: "Under review", module: "candidates", params: { stage: "INTERNAL_REVIEW" } },
  { id: "submitted", section: "candidates", title: "Submitted to employer", module: "candidates", params: { stage: "SUBMITTED,EMPLOYER_REVIEW,SHORTLISTED" } },
  { id: "approved", section: "candidates", title: "Employer approved", module: "candidates", params: { stage: "EMPLOYER_APPROVED" } },
  { id: "rejected", section: "candidates", title: "Rejected", module: "candidates", params: { stage: "REJECTED" } },
  { id: "ready-travel", section: "candidates", title: "Ready to travel", module: "candidates", params: { stage: "TRAVEL" } },
  { id: "arrived", section: "candidates", title: "Travel completed", module: "candidates", params: { stage: "ARRIVED" } },
  { id: "completed", section: "candidates", title: "Completed applications", module: "candidates", params: { stage: "COMPLETED" } },
  { id: "today", section: "interviews", title: "Daily interview schedule", module: "interviews", params: { period: "today" } },
  { id: "tomorrow", section: "interviews", title: "Interviews tomorrow", module: "interviews", params: { period: "tomorrow" } },
  { id: "week", section: "interviews", title: "Interviews this week", module: "interviews", params: { period: "week" } },
  { id: "no-result", section: "interviews", title: "Interviews without a result", module: "interviews", params: { noresult: "1" } },
  { id: "visa-approved", section: "visa", title: "Visa approved", module: "procedures", params: { kind: "VISA", status: "APPROVED,DONE" } },
  { id: "visa-rejected", section: "visa", title: "Visa rejected", module: "procedures", params: { kind: "VISA", status: "REJECTED" } },
  { id: "visa-open", section: "visa", title: "Visa applications in progress", module: "procedures", params: { kind: "VISA", status: "PREPARING,SUBMITTED" } },
  { id: "embassy", section: "visa", title: "Waiting for embassy appointments", module: "procedures", params: { kind: "EMBASSY", status: "PREPARING,SUBMITTED" } },
  { id: "permit-ok", section: "visa", title: "Work permits approved", module: "procedures", params: { kind: "WORK_PERMIT", status: "APPROVED,DONE" } },
  { id: "permit-wait", section: "visa", title: "Waiting for work permits", module: "procedures", params: { kind: "WORK_PERMIT", status: "PREPARING,SUBMITTED" } },
  { id: "visa-ready", section: "visa", title: "Visa ready", module: "procedures", params: { kind: "VISA", status: "DONE" } },
  { id: "travel", section: "visa", title: "Ready to travel", module: "procedures", params: { kind: "TRAVEL", status: "PREPARING,SUBMITTED,APPROVED" } },
  { id: "employers", section: "employers", title: "Employer recruitment report", module: "employers", params: { period: "year" } },
  { id: "professions", section: "employers", title: "Candidates by profession", module: "professions", params: {} },
  { id: "revenue-candidates", section: "accounting", title: "Money received from candidates", module: "money-in", params: { period: "month", partyType: "CANDIDATE", status: "CONFIRMED", group: "currency" } },
  { id: "revenue-agencies", section: "accounting", title: "Money received from agencies", module: "money-in", params: { period: "month", partyType: "AGENCY", status: "CONFIRMED", group: "currency" } },
  { id: "revenue-employers", section: "accounting", title: "Money received from employers", module: "money-in", params: { period: "month", partyType: "EMPLOYER", status: "CONFIRMED", group: "currency" } },
  { id: "cash-today", section: "accounting", title: "Daily cash report", module: "money-in", params: { period: "today", method: "CASH", group: "currency" } },
  { id: "bank-today", section: "accounting", title: "Daily bank transfer report", module: "money-in", params: { period: "today", method: "BANK_TRANSFER", group: "currency" } },
  { id: "advances", section: "accounting", title: "Advance payments", module: "money-in", params: { period: "month", type: "ADVANCE" } },
  { id: "installments", section: "accounting", title: "Installment payments", module: "money-in", params: { period: "month", type: "INSTALLMENT" } },
  { id: "receipts", section: "accounting", title: "Receipts", module: "money-in", params: { period: "month", receipt: "1", status: "CONFIRMED" } },
  { id: "candidate-money", section: "accounting", title: "Candidate payments and balances", module: "candidate-money", params: {} },
  { id: "outstanding", section: "accounting", title: "Candidate outstanding balances", module: "candidate-money", params: { open: "1", sort: "balance", dir: "desc" } },
  { id: "additional", section: "accounting", title: "Additional charges", module: "additional-charges", params: { period: "year" } },
  { id: "company", section: "accounting", title: "Company financial report", module: "company-finance", params: { period: "month" } },
  { id: "staff", section: "staff", title: "Staff performance", module: "staff-performance", params: { period: "month" } },
];
/** Finance reports that already existed: they open in the same report page. */
export const CLASSIC: { name: string; title: string }[] = ["revenue-months", "revenue-years", "profit-loss", "invoices", "expenses", "by-employer", "by-destination", "by-service", "by-staff", "received-by-staff", "payroll", "cash", "outstanding-in"]
  .filter((n) => n in REPORTS).map((n) => ({ name: n, title: REPORTS[n] }));

/* ---------- running a report ---------- */
type Fmt = { t: T; l: Locale; stage: Map<string, string> };
function show(f: Field, v: unknown, x: Fmt): Cell {
  if (v === null || v === undefined || v === "") return null;
  switch (f.kind) {
    case "num": return Number(v);
    case "cur": { const s = String(v); return Number(s).toFixed(/\.\d{3}$/.test(s) && !s.endsWith("0") ? 3 : 2); }
    case "date": return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
    case "country": return countryName(String(v), x.l);
    case "stage": return x.t(x.stage.get(String(v)) ?? String(v));
    case "map": return x.t(f.map?.[String(v)] ?? String(v));
    case "bool": return x.t(v ? "Yes" : "No");
    default: return String(v);
  }
}
const SAFE_DIR = (v?: string) => (v === "desc" ? "desc" : "asc");
/** Runs one report for one person. Every value comes from the database at the moment it is asked for. */
export async function runReport(c: Ctx, moduleKey: string, p: Params, t: T, l: Locale): Promise<ReportOut> {
  const at = new Date().toISOString().slice(0, 16).replace("T", " "), by = c.user.name ?? c.user.email;
  const m = moduleOf(moduleKey);
  if (!m) {
    // a finance report that already existed: the same table, now with the same page, print and export
    if (!(moduleKey in REPORTS)) throw new AppError("Not found", 404);
    if (!mayReport(c, moduleKey)) throw forbidden();
    const d = await dataset(c, moduleKey, p, t, l);
    return { ...d, filters: [], summary: [], landscape: true, sensitive: false, module: moduleKey, by, at };
  }
  if (!mayOpen(c, m)) throw forbidden();
  const allowed = fieldsFor(c, m), want = values(p, "cols");
  let chosen = want.length ? allowed.filter((f) => want.includes(f.key)) : allowed.filter((f) => f.def);
  if (!chosen.length) chosen = allowed.filter((f) => f.def);
  if (!chosen.length) throw forbidden();
  // keep the order the person chose
  if (want.length) chosen = want.map((k) => chosen.find((f) => f.key === k)).filter((f): f is Field => !!f);
  const range = period(p), from = range?.from ?? "1900-01-01", to = range?.to ?? "2999-12-31";
  const raw = (e: string) => sql.raw(e.replaceAll("$FROM", `'${from}'`).replaceAll("$TO", `'${to}'`));
  const where: SQL[] = [];
  if (m.where) where.push(raw(m.where));
  if (m.scoped) { const s = candidateScope(c); if (s) where.push(s); }
  if (m.from.includes("candidates") && m.scoped) {
    if (!p.archived) where.push(sql`candidates.status <> 'ARCHIVED'`);
    if (!p.test) where.push(sql`not candidates.is_test`);
  }
  if (range && m.date) where.push(m.date.timestamp ? sql`(${sql.raw(m.date.expr)} at time zone 'Europe/Tirane')::date between ${from} and ${to}` : sql`${sql.raw(m.date.expr)} between ${from} and ${to}`);
  const used: string[] = [];
  const opts = await filterOptions(t, l);
  for (const f of m.filters) {
    const v = values(p, f.key); if (!v.length) continue;
    const w = f.where(v); if (w) where.push(w);
    if (f.kind === "check") used.push(t(f.label));
    else if (f.kind === "text") used.push(`${t(f.label)}: ${v[0]}`);
    else used.push(`${t(f.label)}: ${v.map((x) => opts[f.options ?? ""]?.find((o) => o.v === x)?.l ?? x).join(", ")}`);
  }
  const group = allowed.find((f) => f.key === p.group && f.group), sort = allowed.find((f) => f.key === p.sort) ?? allowed.find((f) => f.key === m.sort) ?? chosen[0];
  const aggregate = m.key === "professions"; // one line per profession
  const extra: [string, string][] = [];
  if (m.key === "candidates") extra.push(["__id", "candidates.id"], ["__app", "a.id"]);
  if (m.key === "interviews") extra.push(["__status", "i.status"], ["__moved", "i.rescheduled"], ["__past", "i.starts_at < now()"]);
  if (m.key === "money-in") extra.push(["__status", "x.status"], ["__cur", "x.currency"], ["__amount", "x.amount"]);
  const sel = [...chosen.map((f) => sql`${raw(f.expr)} as ${sql.identifier(f.key)}`), ...(group && !chosen.includes(group) ? [sql`${raw(group.expr)} as ${sql.identifier(group.key)}`] : []),
    ...(sort && !chosen.includes(sort) && sort !== group ? [sql`${raw(sort.expr)} as ${sql.identifier(sort.key)}`] : []), ...extra.map(([k, e]) => sql`${sql.raw(e)} as ${sql.identifier(k)}`)];
  const groupBy = aggregate ? sql` group by pr.id, pr.name` : sql``;
  const order = [...(group ? [sql`${sql.identifier(group.key)} asc nulls last`] : []), sql`${sql.identifier(sort.key)} ${sql.raw(SAFE_DIR(p.dir))} nulls last`];
  const data = await rows<Record<string, unknown>>(db, sql`select ${sql.join(sel, sql`, `)} from ${sql.raw(m.from)} ${where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``}${groupBy} order by ${sql.join(order, sql`, `)} limit 5000`);
  const x: Fmt = { t, l, stage: new Map((await stageList()).map((s) => [s.code, s.name])) };
  const sub = [range ? (range.label ? `${t(range.label)}: ` : "") + `${range.from} – ${range.to}` : t("All dates")].join(" · ");
  const summary = m.summary ? await m.summary(data, t, p) : [];
  // totals of the number columns, only for counts and one-currency money
  const curCol = chosen.find((f) => f.key === "currency"), oneCur = !curCol || new Set(data.map((r) => r.currency)).size <= 1;
  for (const f of chosen.filter((f) => f.total && (f.kind === "num" || (f.kind === "cur" && oneCur)))) {
    const s = data.reduce((n, r) => n + Number(r[f.key] ?? 0), 0);
    summary.push([`${t("Total")} · ${t(f.label)}${f.kind === "cur" && data[0]?.currency ? ` (${data[0].currency})` : ""}`, f.kind === "cur" ? s.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 3 }) : String(s)]);
  }
  const title = p.title?.trim().slice(0, 120) || t(PRESETS.find((q) => q.id === p.preset)?.title ?? m.title);
  return {
    title, sub, module: m.key, by, at, landscape: p.layout ? p.layout === "landscape" : !!m.landscape, filters: used, summary,
    sensitive: chosen.some((f) => f.sensitive),
    cols: chosen.map((f) => ({ h: t(f.label), num: f.kind === "num" || f.kind === "cur", cur: f.kind === "cur" })),
    rows: data.map((r) => chosen.map((f) => show(f, r[f.key], x))),
    groups: group ? data.map((r) => { const v = show(group, r[group.key], x); return v === null ? t("Not set") : String(v); }) : undefined,
  };
}

/* ---------- choices for the filter boxes ---------- */
let cache: { at: number; key: string; v: Record<string, Opt[]> } | null = null;
export async function filterOptions(t: T, l: Locale): Promise<Record<string, Opt[]>> {
  if (cache && cache.key === l && Date.now() - cache.at < 30_000) return cache.v;
  const [countries, professions, employers, staff, stages] = await Promise.all([
    rows<{ code: string; is_destination: boolean }>(db, sql`select code, is_destination from countries`),
    rows<{ id: string; name: string }>(db, sql`select id, name from professions where active order by name`),
    rows<{ id: string; name: string }>(db, sql`select id, name from employers where status <> 'ARCHIVED' order by name`),
    rows<{ id: string; name: string }>(db, sql`select id, name from users where status = 'ACTIVE' and role not in ('AGENCY_USER','EMPLOYER_USER','CANDIDATE_USER') order by name`),
    stageList(),
  ]);
  const land = (c: { code: string }) => ({ v: c.code, l: countryName(c.code, l) }), by = (a: Opt, b: Opt) => a.l.localeCompare(b.l, l);
  const map = (m: Record<string, string>) => Object.entries(m).map(([v, x]) => ({ v, l: t(x) }));
  const v: Record<string, Opt[]> = {
    countries: countries.map(land).sort(by), destinations: countries.filter((c) => c.is_destination).map(land).sort(by),
    professions: professions.map((x) => ({ v: x.id, l: t(x.name) })).sort(by), employers: employers.map((x) => ({ v: x.id, l: x.name })), staff: staff.map((x) => ({ v: x.id, l: x.name })),
    stages: stages.filter((s) => s.active).sort((a, b) => a.sort - b.sort).map((s) => ({ v: s.code, l: t(s.name) })),
    procedures: PROCEDURE_STATES.map((x) => ({ v: x.v, l: t(x.l) })), procedureKinds: map(L.PROC), procedureStatus: map(L.PROC_STATUS),
    interviewStatus: map(L.INT_STATUS), interviewStates: [{ v: "scheduled", l: t("Interview scheduled") }, { v: "passed", l: t("Interview passed") }, { v: "failed", l: t("Interview failed") }, { v: "noresult", l: t("Interview without a result") }],
    currencies: CURRENCIES.map((x) => ({ v: x, l: x })), methods: map(L.METHOD), parties: map(L.PARTY), payTypes: L.PAY_TYPE_OPTS.map((x) => ({ v: x.v, l: t(x.l) })), moneyStatus: map(L.MONEY_STATUS),
  };
  cache = { at: Date.now(), key: l, v };
  return v;
}

/* ---------- saved reports: the choices, never the data ---------- */
const KEEP = /^[a-zA-Z]{1,20}$/;
export function cleanParams(p: Params) { return Object.fromEntries(Object.entries(p).filter(([k, v]) => KEEP.test(k) && typeof v === "string" && v.length <= 2000 && !["m", "format", "inline", "save", "saved"].includes(k))) as Record<string, string>; }
export async function saveReport(c: Ctx, i: { name: string; module: string; params: Params; shared: boolean }) {
  const m = moduleOf(i.module), classic = !m && i.module in REPORTS;
  if (!m && !classic) throw new AppError("Not found", 404);
  if (m ? !mayOpen(c, m) : !mayReport(c, i.module)) throw forbidden();
  const nm = i.name.trim().slice(0, 120); if (!nm) throw new AppError("Give the report a name");
  if (i.shared && !can(c, "reports.view")) throw forbidden();
  const [r] = await db.insert(s.savedReports).values({ name: nm, module: i.module, params: cleanParams(i.params), shared: i.shared, createdBy: c.user.id }).returning();
  await audit(db, c, { action: "REPORT_SAVED", entity: "report", entityId: r.id, summary: `${nm} (${i.module})` });
  return r;
}
export async function savedReports(c: Ctx) {
  const list = await db.select().from(s.savedReports).where(and(isNull(s.savedReports.removedAt), or(eq(s.savedReports.createdBy, c.user.id), eq(s.savedReports.shared, true)))).orderBy(asc(s.savedReports.name));
  return list.filter((r) => { const m = moduleOf(r.module); return m ? mayOpen(c, m) : mayReport(c, r.module); });
}
/** Only the person who saved it, or a manager, takes it away. It stays in the database, marked as removed. */
export async function removeReport(c: Ctx, id: string) {
  if (!isUuid(id)) throw new AppError("Not found", 404);
  const [r] = await db.select().from(s.savedReports).where(and(eq(s.savedReports.id, id), isNull(s.savedReports.removedAt)));
  if (!r || (r.createdBy !== c.user.id && !can(c, "staff.manage"))) throw new AppError("Not found", 404);
  await db.update(s.savedReports).set({ removedAt: new Date() }).where(eq(s.savedReports.id, id));
  await audit(db, c, { action: "REPORT_REMOVED", entity: "report", entityId: id, summary: r.name });
}
