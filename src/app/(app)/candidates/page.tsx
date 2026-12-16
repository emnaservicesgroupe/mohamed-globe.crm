import Link from "next/link";
import { staffPage } from "@/app/staff";
import { AVAIL, DOC_STATUS, SOURCE } from "@/lib/labels";
import { can } from "@/server/core";
import { candidateFilter, mapOptions, options } from "@/server/lists";
import { listCandidates } from "@/server/people";
import { Filter } from "@/ui/client";
import { Empty, Head, langName, Pager, query, str, type SP } from "@/ui/kit";
import { CandidateList } from "@/ui/candidate-list";
import { LANGS } from "@/lib/labels";
import { PrintReport } from "@/ui/print-report";
void DOC_STATUS;
export const metadata = { title: "Candidates" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("candidates.edit", "candidates.view_all"), sp = await searchParams, p = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, str(v)])), f = candidateFilter(p);
  const [r, o] = await Promise.all([listCandidates(c, f), options(t, l)]), st = new Map(o.stageRows.map((x) => [x.code, x])), more = ["language", "availability", "source", "missing", "money", "departmentId", "agencyId", "recruiterId", "employerId", "staffId"].some((k) => p[k]);
  const cards = p.view === "cards", exp = `/api/export/candidates${query(sp, { page: undefined, view: undefined })}`, any = Object.entries(p).some(([k, v]) => v && !["view", "page"].includes(k));
  return (
    <>
      <Head title={t("Candidates")} sub={t("{n} in total", { n: r.total })}><PrintReport m="candidates" params={{ q: str(sp.q), stage: str(sp.stage), nationality: str(sp.nationality), destination: str(sp.destination), professionId: str(sp.professionId), employerId: str(sp.employerId), staffId: str(sp.staffId) }} label={t("Print / Report")} />
        <span className="inline-flex"><Link className={`btn rounded-e-none ${cards ? "" : "bg-sky"}`} aria-current={!cards} href={query(sp, { view: undefined })}>{t("Table")}</Link><Link className={`btn rounded-s-none border-s-0 ${cards ? "bg-sky" : ""}`} aria-current={cards} href={query(sp, { view: "cards" })}>{t("Cards")}</Link></span>
        {can(c, "data.export") && <><a className="btn" href={`${exp}&format=xlsx`}>Excel</a><a className="btn" href={`${exp}&format=csv`}>CSV</a></>}
        {can(c, "candidates.edit") && <Link className="btn btn-main" href="/candidates/new">{t("Add a candidate")}</Link>}
      </Head>
      <div className="no-print card mb-4 space-y-2">
        <form className="flex gap-2" action="/candidates">{Object.entries(p).filter(([k, v]) => v && k !== "q" && k !== "page").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<input name="q" defaultValue={p.q} className="input max-w-md" placeholder={t("Search name, reference, phone or passport")} aria-label={t("Search candidates")} /><button className="btn">{t("Search")}</button>{any && <Link className="btn" href="/candidates">{t("Clear")}</Link>}</form>
        <div className="flex flex-wrap gap-2"><Filter name="nationality" label={t("Nationality")} value={p.nationality} options={o.countries} /><Filter name="destination" label={t("Destination")} value={p.destination} options={o.destinations} /><Filter name="professionId" label={t("Profession")} value={p.professionId} options={o.professions} /><Filter name="stage" label={t("Stage")} value={p.stage} options={o.stages} /><Filter name="status" label={t("File")} value={p.status} options={[{ v: "DRAFT", l: t("Drafts to check") }, { v: "ARCHIVED", l: t("Archived") }]} /></div>
        <details open={more}><summary className="text-navy">{t("More filters")}</summary><div className="mt-2 flex flex-wrap gap-2"><Filter name="language" label={t("Language")} value={p.language} options={LANGS.map((x) => ({ v: x, l: langName(x, l) }))} /><Filter name="availability" label={t("Availability")} value={p.availability} options={mapOptions(t, AVAIL)} /><Filter name="source" label={t("Source")} value={p.source} options={mapOptions(t, SOURCE)} /><Filter name="departmentId" label={t("Department")} value={p.departmentId} options={o.departments} /><Filter name="missing" label={t("Missing document")} value={p.missing} options={[{ v: "PASSPORT", l: t("Passport") }, { v: "PHOTO", l: t("Candidate photo") }, { v: "CV", l: t("CV") }, { v: "BIRTH_CERTIFICATE", l: t("Birth certificate") }, { v: "INTRO_VIDEO", l: t("Introduction video") }]} />
          <Filter name="money" label={t("Payment")} value={p.money} options={[{ v: "open", l: t("Money still open") }, { v: "paid", l: t("Paid in full") }]} />{can(c, "partners.view") && <><Filter name="agencyId" label={t("Agency")} value={p.agencyId} options={o.agencies} /><Filter name="recruiterId" label={t("Recruitment company")} value={p.recruiterId} options={o.recruiters} /><Filter name="employerId" label={t("Employer")} value={p.employerId} options={o.employers} /></>}{can(c, "candidates.view_all") && <Filter name="staffId" label={t("Responsible")} value={p.staffId} options={o.staff} />}</div></details>
      </div>
      {r.list.length ? <CandidateList move={can(c, "applications.edit") && (p.status ?? "ACTIVE") === "ACTIVE"} stages={o.stageRows.filter((x) => x.active).map((x) => ({ v: x.code, l: t(x.name), kind: x.kind, sort: x.sort }))} cards={cards} share={can(c, "sharing.manage") && (p.status ?? "ACTIVE") === "ACTIVE"} exportUrl={can(c, "data.export") ? "/api/export/candidates" : null} rows={r.list.map((x) => ({
        id: x.k.id, ref: x.k.ref, name: [x.k.firstName, x.k.secondName, x.k.lastName].filter(Boolean).join(" "), photo: x.k.photoDocId, nationality: x.k.nationality, profession: x.profession && t(x.profession), years: x.k.yearsExperience, phone: x.k.phone, source: t(SOURCE[x.k.sourceType]), firms: [...(x.recruiter ? [{ name: x.recruiter, logo: x.recruiterLogo, label: t("Recruitment company") }] : []), ...(x.agency ? [{ name: x.agency, logo: x.agencyLogo, label: t("Agency") }] : [])], staff: x.staff, consent: x.k.shareConsent, test: x.k.isTest,
        apps: x.apps.map((a) => ({ id: a.id, ref: a.ref, destination: a.destination, stage: t(st.get(a.stage)?.name ?? a.stage), code: a.stage, resume: a.resume_stage, employer: a.employer, employerLogo: a.employer_logo })), money: x.money,
      }))} /> : <Empty action={can(c, "candidates.edit") && !any ? <Link className="btn btn-main" href="/candidates/new">{t("Add the first candidate")}</Link> : undefined}>{t(any ? "No candidate matches these filters." : "There are no candidates yet.")}</Empty>}
      <Pager page={r.page} pages={r.pages} total={r.total} t={t} href={(n) => `/candidates${query(sp, { page: n })}`} />
    </>
  );
}
