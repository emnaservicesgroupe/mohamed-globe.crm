import Link from "next/link";
import { staffPage } from "@/app/staff";
import { JOB_STATUS } from "@/lib/labels";
import { can, isUuid } from "@/server/core";
import { listJobs } from "@/server/business";
import { mapOptions, options } from "@/server/lists";
import { Filter } from "@/ui/client";
import { Country, day, Empty, Head, Money, query, Status, str, type SP } from "@/ui/kit";
import { PrintReport } from "@/ui/print-report";
export const metadata = { title: "Jobs" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("partners.view"), sp = await searchParams, u = (k: string) => (isUuid(str(sp[k])) ? str(sp[k]) : undefined), p = { q: str(sp.q), destination: str(sp.destination), status: str(sp.status), employerId: u("employerId"), professionId: u("professionId") }, [list, o] = await Promise.all([listJobs(c, p), options(t, l)]);
  return <><Head title={t("Jobs")} sub={t("Workers that employers asked us for.")}><PrintReport m="employers" params={{ period: "year" }} label={t("Print / Report")} />{can(c, "data.export") && <a className="btn" href={`/api/export/jobs${query(sp, {})}`}>Excel</a>}{can(c, "jobs.edit") && <Link className="btn btn-main" href="/jobs/new">{t("Add a job")}</Link>}</Head>
    <div className="no-print mb-4 flex flex-wrap items-end gap-2"><form className="min-w-56 flex-[2]"><label className="label" htmlFor="q">{t("Search")}</label><input id="q" name="q" defaultValue={p.q} className="input" /></form><Filter name="destination" label={t("Destination")} value={p.destination} options={o.destinations} /><Filter name="employerId" label={t("Employer")} value={p.employerId} options={o.employers} /><Filter name="professionId" label={t("Profession")} value={p.professionId} options={o.professions} /><Filter name="status" label={t("Status")} value={p.status} options={mapOptions(t, JOB_STATUS)} /></div>
    {list.length ? <div className="scroll-x rounded-lg border border-line bg-white"><table className="tbl"><thead><tr><th>{t("Job title")}</th><th>{t("Employer")}</th><th>{t("Destination")}</th><th className="!text-end">{t("Workers")}</th><th className="!text-end">{t("Candidates")}</th><th className="!text-end">{t("Placed")}</th><th className="!text-end">{t("Salary per month")}</th><th>{t("Deadline")}</th><th>{t("Status")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.j.id}><td><Link className="link" href={`/jobs/${x.j.id}`}>{x.j.title}</Link><div className="num text-xs text-mute">{x.j.ref}</div></td><td>{x.employer}</td><td><Country code={x.j.destination} l={l} /></td><td className="num text-end">{x.j.workers}</td><td className="num text-end">{x.applied}</td><td className="num text-end">{x.placed}</td><td className="text-end">{x.j.salary && x.j.salaryCurrency ? <Money v={x.j.salary} c={x.j.salaryCurrency} /> : "—"}</td><td>{day(x.j.deadline, l)}</td><td><Status t={t} code={x.j.status} map={JOB_STATUS} /></td></tr>)}</tbody></table></div> : <Empty>{t("No jobs for this choice.")}</Empty>}</>;
}
