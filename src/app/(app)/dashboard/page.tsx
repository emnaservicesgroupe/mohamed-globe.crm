import Link from "next/link";
import { staffPage } from "@/app/staff";
import { attendanceAction } from "@/app/actions";
import { and, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { can, today } from "@/server/core";
import { listTasks } from "@/server/business";
import { options } from "@/server/lists";
import { fullName } from "@/server/people";
import { cashFlow, financeOverview, rangeOf, recruitmentStats, type PipelineFilter } from "@/server/reports";
import { Act, Filter } from "@/ui/client";
import { Card, countryName, Empty, Flag, Head, MoneyList, str, time, type SP } from "@/ui/kit";
import { add } from "@/lib/money";
import { PrintReport } from "@/ui/print-report";

export const metadata = { title: "Dashboard" };
const K = ["nationality", "destination", "professionId", "employerId", "agencyId", "recruiterId", "staffId", "from", "to"] as const;
export default async function Dashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage(), sp = await searchParams, f = Object.fromEntries(K.map((k) => [k, str(sp[k])]).filter(([, v]) => v && !/[^\w-]/.test(v as string))) as PipelineFilter;
  const recruit = can(c, "candidates.edit") || can(c, "candidates.view_all") || can(c, "applications.edit"), fin = can(c, "finance.view") && can(c, "finance.costs");
  const [st, o, tasks, money, week, [att]] = await Promise.all([recruit ? recruitmentStats(c, f) : null, options(t, l), listTasks(c, { status: "OPEN", mine: true }), fin ? financeOverview(c) : null, fin ? cashFlow(rangeOf("week")) : null, db.select().from(s.attendance).where(and(eq(s.attendance.userId, c.user.id), eq(s.attendance.day, today())))]);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/Tirane" }).format(new Date())), hello = t(hour < 12 ? "Good morning, {name}" : hour < 18 ? "Good afternoon, {name}" : "Good evening, {name}", { name: c.user.name.split(" ")[0] });
  const q = (x: Record<string, string>) => `/applications?${new URLSearchParams({ ...(f as Record<string, string>), ...x })}`;
  const n = (...codes: string[]) => codes.reduce((a, k) => a + (st?.stages[k] ?? 0), 0);
  const kpi = st ? [
    [t("Candidates"), st.candidates, `/candidates`], [t("Applications"), st.applications, "/applications"], [t("Without an application"), st.without, "/candidates"], [t("Documents missing"), n("DOCS_REQUIRED", "MISSING_INFO"), q({ stage: "DOCS_REQUIRED" })],
    [t("With employers"), n("SUBMITTED", "EMPLOYER_REVIEW", "SHORTLISTED"), q({ stage: "SUBMITTED" })], [t("Approved by employers"), st.reviews.approved, "/sharing/reviews?all=1"], [t("Employer answers to handle"), st.reviews.waiting, "/sharing/reviews"], [t("Interviews"), n("INTERVIEW"), q({ stage: "INTERVIEW" })],
    [t("Work permit"), n("WORK_PERMIT"), q({ stage: "WORK_PERMIT" })], [t("Embassy and visa"), n("EMBASSY", "VISA_APPLICATION"), q({ stage: "VISA_APPLICATION" })], [t("Visa approved"), n("VISA_APPROVED", "TRAVEL", "ARRIVED", "COMPLETED"), q({ stage: "VISA_APPROVED" })], [t("Completed"), n("COMPLETED"), q({ stage: "COMPLETED" })],
  ] as [string, number, string][] : [];
  const main = o.stageRows.filter((x) => x.kind === "MAIN"), max = Math.max(1, ...main.map((x) => st?.stages[x.code] ?? 0));
  const open = (dir: "IN" | "OUT") => { const m = new Map<string, string>(); for (const r of money?.open ?? []) if (r.direction === dir) m.set(r.currency, add(m.get(r.currency), r.due, r.agreed)); return [...m].map(([currency, amount]) => ({ currency, amount })); };
  const held = (dir: "IN" | "OUT") => { const m = new Map<string, string>(); for (const a of money?.advances ?? []) if (a.direction === dir) m.set(a.currency, add(m.get(a.currency), a.amount)); return [...m].map(([currency, amount]) => ({ currency, amount })); };
  return (
    <>
      <Head title={hello} sub={new Intl.DateTimeFormat(l === "ar" ? "ar-u-nu-latn" : l, { dateStyle: "full", timeZone: "Europe/Tirane" }).format(new Date())}><PrintReport m="interviews" params={{ period: "today", preset: "today" }} label={t("Today's interviews")} /><a className="btn" href="/reports">{t("Reports and printing")}</a>
        {!att?.outAt && <Act action={attendanceAction} className="btn">{t(att ? "Check out" : "Check in")}</Act>}
        {can(c, "candidates.edit") && <Link className="btn btn-main" href="/candidates/new">{t("Add a candidate")}</Link>}
      </Head>
      {st && <>
        <div className="no-print mb-4 flex flex-wrap gap-2">
          <Filter name="destination" label={t("Destination")} value={f.destination} options={o.destinations} /><Filter name="nationality" label={t("Nationality")} value={f.nationality} options={o.countries} /><Filter name="professionId" label={t("Profession")} value={f.professionId} options={o.professions} />
          {can(c, "partners.view") && <><Filter name="employerId" label={t("Employer")} value={f.employerId} options={o.employers} /><Filter name="agencyId" label={t("Agency")} value={f.agencyId} options={o.agencies} /><Filter name="recruiterId" label={t("Recruitment company")} value={f.recruiterId} options={o.recruiters} /></>}
          {can(c, "candidates.view_all") && <Filter name="staffId" label={t("Responsible")} value={f.staffId} options={o.staff} />}
        </div>
        <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 xl:grid-cols-6">{kpi.map(([k, v, href]) => { const inside = <><div className="num text-xl font-semibold text-navy">{v}</div><div className="text-xs text-mute">{k}</div></>, ok = href.startsWith("/sharing") ? can(c, "sharing.manage") || can(c, "applications.edit") : !href.startsWith("/applications") || recruit; return ok ? <Link key={k} href={href} className="bg-white px-3 py-2.5 hover:bg-sky">{inside}</Link> : <div key={k} className="bg-white px-3 py-2.5">{inside}</div>; })}</div>
      </>}
      <div className="grid gap-4 lg:grid-cols-3">
        {st && <Card title={t("Applications by stage")} className="lg:col-span-2"><ul className="space-y-1">{main.filter((x) => x.active).map((x) => <li key={x.code}><Link href={q({ stage: x.code })} className="grid grid-cols-[minmax(0,11rem)_1fr_2.5rem] items-center gap-2 rounded hover:bg-sky"><span className="truncate">{t(x.name)}</span><span className="h-2.5 rounded-sm bg-sky"><span className="block h-full rounded-sm bg-navy" style={{ width: `${((st.stages[x.code] ?? 0) / max) * 100}%` }} /></span><span className="num text-end">{st.stages[x.code] ?? 0}</span></Link></li>)}</ul></Card>}
        <div className="space-y-4">
          <Card title={t("My tasks")} right={<Link className="link" href="/calendar">{t("All")}</Link>}>{tasks.length ? <ul className="divide-y divide-line">{tasks.slice(0, 7).map((x) => <li key={x.t.id} className="py-2"><div className="font-medium">{x.t.title}</div><div className="text-xs text-mute">{x.t.dueAt ? <span className={x.t.dueAt < new Date() ? "text-red-700" : ""}>{time(x.t.dueAt, l)}</span> : t("No date")}{x.candidate && <> · <Link className="link" href={`/candidates/${x.candidate.id}`}>{fullName(x.candidate)}</Link></>}</div></li>)}</ul> : <p className="text-mute">{t("No open tasks.")}</p>}</Card>
          {money && <Card title={t("Money")} right={<Link className="link" href="/finance">{t("Details")}</Link>}>
            <table className="tbl"><tbody>
              <tr><td>{t("Received today")}</td><td className="text-end"><MoneyList list={money.day.map((x) => ({ currency: x.currency, amount: x.received }))} /></td></tr>
              <tr><td>{t("Received this week")}</td><td className="text-end"><MoneyList list={(week ?? []).map((x) => ({ currency: x.currency, amount: x.received }))} /></td></tr>
              <tr><td>{t("Received this month")}</td><td className="text-end"><MoneyList list={money.month.map((x) => ({ currency: x.currency, amount: x.received }))} /></td></tr>
              <tr><td>{t("Net profit this month")}</td><td className="text-end"><MoneyList list={money.pnlMonth.map((x) => ({ currency: x.currency, amount: x.net }))} /></td></tr>
              <tr><td>{t("Owed to us")}</td><td className="text-end"><MoneyList list={open("IN")} /></td></tr>
              <tr><td>{t("Owed by us")}</td><td className="text-end"><MoneyList list={open("OUT")} /></td></tr>
              {([["IN", "Advances received, not used"], ["OUT", "Advances paid, not used"]] as const).map(([d, n]) => <tr key={d}><td><Link className="link" href="/finance/reports?name=advances">{t(n)}</Link></td><td className="text-end"><MoneyList list={held(d)} /></td></tr>)}
              {([["IN", "late", "Installments late"], ["IN", "soon", "Installments in the next 30 days"], ["OUT", "soon", "Installments we must pay (30 days)"]] as const).map(([d, k, n]) => <tr key={d + k}><td><Link className="link" href="/finance/reports?name=installments">{t(n)}</Link></td><td className={`text-end ${k === "late" && money.installments.some((x) => x.direction === d && x.late_n) ? "text-red-700" : ""}`}><MoneyList list={money.installments.filter((x) => x.direction === d).map((x) => ({ currency: x.currency, amount: d === "OUT" ? add(x.late, x.soon) : x[k] })).filter((x) => Number(x.amount))} /></td></tr>)}
              <tr><td><Link className="link" href="/finance/payments?status=PENDING">{t("Waiting for confirmation")}</Link></td><td className="num text-end">{money.pending.reduce((a, x) => a + x.n, 0)}</td></tr>
            </tbody></table></Card>}
          {st && <Card title={t("Destinations")}>{st.byDestination.length ? <ul className="space-y-1">{st.byDestination.map((x) => <li key={x.code} className="flex items-center gap-2"><Flag code={x.code} /><span className="flex-1">{countryName(x.code, l)}</span><span className="num">{x.n}</span></li>)}</ul> : <p className="text-mute">{t("No applications yet.")}</p>}</Card>}
          {st && st.byNationality.length > 0 && <Card title={t("Nationalities")}><ul className="space-y-1">{st.byNationality.map((x) => <li key={x.code} className="flex items-center gap-2"><Flag code={x.code} /><span className="flex-1">{countryName(x.code, l)}</span><span className="num">{x.n}</span></li>)}</ul></Card>}
        </div>
      </div>
      {!st && !money && <Empty>{t("Use the menu to open your work.")}</Empty>}
    </>
  );
}
