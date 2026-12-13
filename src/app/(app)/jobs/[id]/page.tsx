import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { applicationAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { GENDER, JOB_STATUS } from "@/lib/labels";
import { can, isUuid } from "@/server/core";
import { matchJob } from "@/server/business";
import { options } from "@/server/lists";
import { Act } from "@/ui/client";
import { JobForm } from "@/ui/job-form";
import { Badge, Card, Country, countryName, day, Empty, Facts, Head, langName, Money, Photo, Status, str, Tabs, type SP } from "@/ui/kit";
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params, { c, t, l } = await staffPage("partners.view"); if (!isUuid(id)) notFound();
  const [[j], o, matches] = await Promise.all([db.select({ j: s.jobs, e: s.employers.name }).from(s.jobs).innerJoin(s.employers, eq(s.employers.id, s.jobs.employerId)).where(eq(s.jobs.id, id)), options(t, l), matchJob(c, id).catch(() => [])]); if (!j) notFound();
  const tab = str((await searchParams).tab) ?? "match", x = j.j, why = (v: string) => t(v);
  return <><Head title={x.title} sub={<span className="flex flex-wrap items-center gap-3"><Link className="link" href={`/partners/employers/${x.employerId}`}>{j.e}</Link><Country code={x.destination} l={l} /><Status t={t} code={x.status} map={JOB_STATUS} /><span className="num">{x.ref}</span></span>}>{can(c, "sharing.manage") && matches.length > 0 && <Link className="btn btn-main" href={`/sharing/new?job=${id}&ids=${matches.filter((m) => m.candidate.shareConsent).slice(0, 30).map((m) => m.candidate.id).join(",")}`}>{t("Share the best matches")}</Link>}</Head>
    <Tabs now={tab} items={[{ key: "match", label: t("Matching candidates"), n: matches.length, href: `/jobs/${id}` }, { key: "details", label: t("Job details"), href: `/jobs/${id}?tab=details` }, ...(can(c, "jobs.edit") ? [{ key: "edit", label: t("Edit"), href: `/jobs/${id}?tab=edit` }] : [])]} />
    {tab === "match" && (matches.length ? <ul className="space-y-2">{matches.map((m) => <li key={m.candidate.id} className="card flex flex-wrap items-center gap-3 py-3"><Photo doc={m.candidate.photoDocId} name={m.name} /><div className="min-w-52"><Link className="link" href={`/candidates/${m.candidate.id}`}>{m.name}</Link><div className="text-xs text-mute"><span className="num">{m.candidate.ref}</span> · {countryName(m.candidate.nationality, l)}</div></div><div className="flex flex-1 flex-wrap gap-1">{m.reasons.map((r) => <Badge key={r} tone="green">{why(r)}</Badge>)}{m.gaps.map((r) => <Badge key={r} tone="amber">{why(r)}</Badge>)}</div><span className="num text-mute">{t("{n} points", { n: m.score })}</span>{m.alreadyApplied ? <Badge tone="blue">{t("Already applied")}</Badge> : can(c, "applications.edit") && x.status === "OPEN" && <Act action={applicationAction} data={{ candidateId: m.candidate.id, destination: x.destination, jobId: id, payer: "CANDIDATE" }}>{t("Create the application")}</Act>}</li>)}</ul> : <Empty>{t("No candidate fits this job yet. The profession, nationality and gender must match.")}</Empty>)}
    {tab === "details" && <Card><Facts cols={3} rows={[[t("Number of workers"), x.workers], [t("City or place"), x.location], [t("Salary per month"), x.salary && x.salaryCurrency && <Money v={x.salary} c={x.salaryCurrency} />], [t("Working hours"), x.workingHours], [t("Overtime"), x.overtime], [t("Contract length (months)"), x.contractMonths], [t("Accommodation"), t(x.accommodation ? "Yes" : "No")], [t("Meals"), t(x.meals ? "Yes" : "No")], [t("Transport"), t(x.transport ? "Yes" : "No")], [t("Accepted nationalities"), x.nationalities.map((n) => countryName(n, l)).join(", ") || t("Any")], [t("Gender"), x.gender ? t(GENDER[x.gender]) : t("Any")], [t("Languages"), x.languages.map((n) => langName(n, l)).join(", ")], [t("Least years of experience"), x.minExperience], [t("Starts on"), x.startDate && day(x.startDate, l)], [t("Deadline"), x.deadline && day(x.deadline, l)], [t("Qualifications"), x.qualifications], [t("Description"), x.description]]} /></Card>}
    {tab === "edit" && can(c, "jobs.edit") && <JobForm lists={o} v={x} />}</>;
}
