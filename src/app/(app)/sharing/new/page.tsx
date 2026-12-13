import { and, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { isUuid } from "@/server/core";
import { options } from "@/server/lists";
import { fullName } from "@/server/people";
import { candidateScope } from "@/server/scope";
import { Badge, Card, Country, Empty, Head, Note, Photo, str, type SP } from "@/ui/kit";
import { ShareForm } from "@/ui/share-form";
export const metadata = { title: "Share candidates" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("sharing.manage"), sp = await searchParams, ids = (str(sp.ids) ?? "").split(",").filter(isUuid).slice(0, 200);
  const list = ids.length ? await db.select({ k: s.candidates, photos: sql<number>`(select count(*)::int from documents d where d.candidate_id = candidates.id and d.removed_at is null and d.status = 'APPROVED' and d.category = 'PHOTO')`, videos: sql<number>`(select count(*)::int from documents d where d.candidate_id = candidates.id and d.removed_at is null and d.status = 'APPROVED' and d.category in ('INTRO_VIDEO','WORK_VIDEO'))` }).from(s.candidates).where(and(inArray(s.candidates.id, ids), candidateScope(c), eq(s.candidates.status, "ACTIVE"))) : [];
  const ok = list.filter((x) => x.k.shareConsent), no = list.filter((x) => !x.k.shareConsent), [o, emp, jobs] = await Promise.all([options(t, l), db.select({ v: s.employers.id, l: s.employers.name, contact: s.employers.contactPerson, email: s.employers.email }).from(s.employers).where(sql`${s.employers.status} <> 'ARCHIVED'`).orderBy(s.employers.name), db.select({ v: s.jobs.id, l: s.jobs.title, employer: s.jobs.employerId }).from(s.jobs).where(eq(s.jobs.status, "OPEN"))]);
  if (!list.length) return <><Head title={t("Share with an employer")} /><Empty action={<Link className="btn btn-main" href="/candidates">{t("Choose candidates")}</Link>}>{t("Choose one or more candidates in the list first.")}</Empty></>;
  return <><Head title={t("Share with an employer")} sub={t("The employer sees the photo, reference, first name, profession, skills, languages and approved videos. Never phone numbers, passports, documents or money.")} />
    {no.length > 0 && <div className="mb-4"><Note>{t("Left out, because they did not agree to be shown to employers")}: {no.map((x) => <Link key={x.k.id} className="link me-2" href={`/candidates/${x.k.id}/edit`}>{fullName(x.k)}</Link>)}</Note></div>}
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">{ok.length ? <Card title={t("The link")}><ShareForm ids={ok.map((x) => x.k.id)} employers={emp} jobs={jobs} destinations={o.destinations} job={str(sp.job)} /></Card> : <Empty>{t("None of these candidates can be shared yet.")}</Empty>}
      <Card title={t("{n} candidates", { n: ok.length })}><ul className="divide-y divide-line">{ok.map(({ k, photos, videos }) => <li key={k.id} className="flex items-center gap-2 py-2"><Photo doc={k.photoDocId} name={fullName(k)} size={32} /><div className="flex-1"><div>{fullName(k)}</div><div className="text-xs"><Country code={k.nationality} l={l} /></div></div>{!photos && <Badge tone="amber">{t("No approved photo")}</Badge>}{!videos && <Badge tone="grey">{t("No video")}</Badge>}</li>)}</ul></Card></div></>;
}
