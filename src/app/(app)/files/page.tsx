import { and, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { reviewDocAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can } from "@/server/core";
import { DOC_CATEGORIES, type DocCategory } from "@/server/files";
import { fullName } from "@/server/people";
import { candidateScope } from "@/server/scope";
import { Act } from "@/ui/client";
import { Badge, Empty, Head, time } from "@/ui/kit";
export const metadata = { title: "Files to review" };
export default async function Page() {
  const { c, t, l } = await staffPage("documents.review");
  const list = await db.select({ d: s.documents, k: s.candidates }).from(s.documents).innerJoin(s.candidates, eq(s.candidates.id, s.documents.candidateId)).where(and(candidateScope(c), eq(s.documents.status, "PENDING"), isNull(s.documents.removedAt))).orderBy(desc(s.documents.createdAt)).limit(200);
  return <><Head title={t("Files to review")} sub={t("Employers only see photos and videos that were approved here.")} />{list.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map(({ d, k }) => { const def = DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER, see = !def.private || can(c, "documents.private"); return <li key={d.id} className="card"><div className="flex items-start justify-between gap-2"><div><b>{t(def.label)}</b><div><Link className="link" href={`/candidates/${k.id}?tab=documents`}>{fullName(k)}</Link> <span className="num text-xs text-mute">{k.ref}</span></div></div>{d.scanStatus === "NOT_SCANNED" && <Badge>{t("No virus scan")}</Badge>}</div><p className="my-1 truncate text-xs text-mute" dir="auto">{d.fileName} · {d.uploadedLabel} · {time(d.createdAt, l)}</p>
    {d.mime.startsWith("video/") && <video controls preload="metadata" className="my-2 max-h-56 w-full rounded bg-black" src={`/api/files/${d.id}`} />}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {d.category === "PHOTO" && <img src={`/api/files/${d.id}`} alt={t("Candidate photo")} className="my-2 max-h-56 rounded object-contain" loading="lazy" />}
    <div className="flex flex-wrap gap-2">{see ? <><a className="btn btn-sm" href={`/api/files/${d.id}`} target="_blank" rel="noreferrer">{t("Open")}</a><Act action={reviewDocAction} data={{ id: d.id, to: "APPROVED" }} className="btn btn-sm btn-main">{t("Approve")}</Act><Act action={reviewDocAction} data={{ id: d.id, to: "REJECTED" }} reason={t("Reject this file")}>{t("Reject")}</Act></> : <span className="text-xs text-mute">{t("Private document")}</span>}</div></li>; })}</ul> : <Empty>{t("Nothing waits for review.")}</Empty>}</>;
}
