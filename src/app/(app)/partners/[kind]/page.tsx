import Link from "next/link";
import { notFound } from "next/navigation";
import { staffPage } from "@/app/staff";
import { BIZ_STATUS } from "@/lib/labels";
import { can } from "@/server/core";
import { listBusinesses, type Kind } from "@/server/business";
import { mapOptions, options } from "@/server/lists";
import { Filter } from "@/ui/client";
import { Country, day, Empty, Head, Logo, query, Status, str, type SP } from "@/ui/kit";
import { PrintReport } from "@/ui/print-report";
const TITLES: Record<string, [string, string, string]> = { employers: ["Employers", "Add an employer", "Companies that need workers."], agencies: ["Agencies", "Add an agency", "Our clients who send candidates for our services."], recruiters: ["Recruitment companies", "Add a recruitment company", "Companies that supply candidates to us and that we pay."] };
export default async function Page({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<SP> }) {
  const { kind } = await params; if (!(kind in TITLES)) notFound();
  const { c, t, l } = await staffPage("partners.view"), sp = await searchParams, p = { q: str(sp.q), country: str(sp.country), status: str(sp.status), due: str(sp.due) === "1" }, [list, o] = await Promise.all([listBusinesses(c, kind as Kind, p), options(t, l)]);
  return <><Head title={t(TITLES[kind][0])} sub={t(TITLES[kind][2])}>{kind === "employers" && <PrintReport m="employers" params={{ period: "year" }} label={t("Print / Report")} />}{can(c, "data.export") && <a className="btn" href={`/api/export/${kind}${query(sp, {})}`}>Excel</a>}{can(c, "partners.edit") && <Link className="btn btn-main" href={`/partners/${kind}/new`}>{t(TITLES[kind][1])}</Link>}</Head>
    <div className="no-print mb-4 flex flex-wrap items-end gap-2"><form className="min-w-56 flex-[2]"><label className="label" htmlFor="q">{t("Search")}</label><input id="q" name="q" defaultValue={p.q} className="input" /></form><Filter name="country" label={t("Country")} value={p.country} options={o.countries} /><Filter name="status" label={t("Status")} value={p.status} options={mapOptions(t, BIZ_STATUS)} /><Filter name="due" label={t("Contact again")} value={p.due ? "1" : ""} options={[{ v: "1", l: t("Due today or before") }]} /></div>
    {list.length ? <div className="scroll-x rounded-lg border border-line bg-white"><table className="tbl"><thead><tr><th>{t("Company")}</th><th>{t("Country")}</th><th>{t("Contact person")}</th><th>{t("Phone")}</th><th className="!text-end">{t("Candidates")}</th><th className="!text-end">{t("In progress")}</th>{kind === "employers" && <th className="!text-end">{t("Open jobs")}</th>}<th>{t("Contact again on")}</th><th>{t("Status")}</th></tr></thead><tbody>{list.map(({ b, ...x }) => <tr key={b.id}><td><span className="flex items-center gap-2.5"><Logo doc={b.logoDocId} name={b.name} /><Link className="link" href={`/partners/${kind}/${b.id}`}>{b.name}</Link></span></td><td><Country code={b.countryCode} l={l} /></td><td>{b.contactPerson ?? "—"}</td><td className="num">{b.phone ?? "—"}</td><td className="num text-end">{x.candidates}</td><td className="num text-end">{x.active}</td>{kind === "employers" && <td className="num text-end">{x.jobs}</td>}<td>{day(b.followUpOn, l)}</td><td><Status t={t} code={b.status} map={BIZ_STATUS} /></td></tr>)}</tbody></table></div> : <Empty>{t("Nothing here yet.")}</Empty>}</>;
}
