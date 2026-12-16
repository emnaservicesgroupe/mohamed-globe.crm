import { and, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can, isUuid } from "@/server/core";
import { options } from "@/server/lists";
import { fullName } from "@/server/people";
import { candidateScope } from "@/server/scope";
import { Filter } from "@/ui/client";
import { Country, Empty, Head, Photo, str, time, type SP } from "@/ui/kit";
import { Progress } from "@/ui/timeline";
import { PrintReport } from "@/ui/print-report";
export const metadata = { title: "Applications" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("applications.edit", "candidates.view_all", "candidates.edit"), sp = await searchParams, v = (k: string) => str(sp[k]), u = (k: string) => (isUuid(v(k)) ? v(k)! : null), a = s.applications;
  const [o, counts, list] = await Promise.all([options(t, l),
    db.select({ stage: a.stage, n: sql<number>`count(*)::int` }).from(a).innerJoin(s.candidates, eq(s.candidates.id, a.candidateId)).where(and(candidateScope(c), eq(s.candidates.status, "ACTIVE"))).groupBy(a.stage),
    db.select({ a, k: s.candidates, employer: s.employers.name, staff: s.users.name, service: s.services.name }).from(a).innerJoin(s.candidates, eq(s.candidates.id, a.candidateId)).leftJoin(s.employers, eq(s.employers.id, a.employerId)).leftJoin(s.users, eq(s.users.id, a.assignedTo)).leftJoin(s.services, eq(s.services.id, a.serviceId))
      .where(and(candidateScope(c), eq(s.candidates.status, "ACTIVE"), v("stage") ? eq(a.stage, v("stage")!) : sql`${a.stage} not in ('COMPLETED','REJECTED','CANCELLED')`, v("destination") ? eq(a.destination, v("destination")!) : undefined, v("nationality") ? eq(s.candidates.nationality, v("nationality")!) : undefined, u("professionId") ? eq(a.professionId, u("professionId")!) : undefined, u("employerId") ? eq(a.employerId, u("employerId")!) : undefined, u("agencyId") ? eq(a.agencyId, u("agencyId")!) : undefined, u("recruiterId") ? eq(a.recruiterId, u("recruiterId")!) : undefined, u("staffId") ? eq(a.assignedTo, u("staffId")!) : undefined)).orderBy(desc(a.updatedAt)).limit(300)]);
  const n = new Map(counts.map((x) => [x.stage, x.n]));
  return <>
    <Head title={t("Applications")} sub={t("One candidate can have several applications, each with its own country, employer and price.")}><PrintReport m="procedures" label={t("Print / Report")} /><PrintReport m="candidates" label={t("Candidates by status")} /></Head>
    <div className="no-print mb-4 flex flex-wrap gap-2"><Filter name="stage" label={t("Stage")} value={v("stage")} options={o.stages.map((x) => ({ v: x.v, l: `${x.l} (${n.get(x.v) ?? 0})` }))} /><Filter name="destination" label={t("Destination")} value={v("destination")} options={o.destinations} /><Filter name="nationality" label={t("Nationality")} value={v("nationality")} options={o.countries} />{can(c, "partners.view") && <><Filter name="employerId" label={t("Employer")} value={v("employerId")} options={o.employers} /><Filter name="agencyId" label={t("Agency")} value={v("agencyId")} options={o.agencies} /><Filter name="recruiterId" label={t("Recruitment company")} value={v("recruiterId")} options={o.recruiters} /></>}{can(c, "candidates.view_all") && <Filter name="staffId" label={t("Responsible")} value={v("staffId")} options={o.staff} />}</div>
    {list.length ? <ul className="space-y-2">{list.map((x) => <li key={x.a.id} className="card grid gap-3 py-3 md:grid-cols-[16rem_14rem_1fr] md:items-center"><div className="flex items-center gap-2.5"><Photo doc={x.k.photoDocId} name={fullName(x.k)} /><div className="min-w-0"><Link className="link" href={`/candidates/${x.k.id}?tab=applications`}>{fullName(x.k)}</Link><div className="num text-xs text-mute">{x.k.ref} · {x.a.ref}</div></div></div><div><Country code={x.a.destination} l={l} /><div className="text-xs text-mute">{[x.employer, x.service, x.staff].filter(Boolean).join(" · ") || "—"}</div></div><div><Progress stages={o.stageRows} now={x.a.stage} resume={x.a.resumeStage} t={t} /><div className="mt-1 text-xs text-mute">{t("Last change")}: {time(x.a.updatedAt, l)}</div></div></li>)}</ul> : <Empty>{t("No applications for this choice.")}</Empty>}
  </>;
}
