import Link from "next/link";
import { handleReviewAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { DECISION } from "@/lib/labels";
import { options } from "@/server/lists";
import { fullName } from "@/server/people";
import { reviewQueue } from "@/server/sharing";
import { Act } from "@/ui/client";
import { Empty, Head, Photo, Status, str, Tabs, time, type SP } from "@/ui/kit";
export const metadata = { title: "Employer answers" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("sharing.manage", "applications.edit"), all = str((await searchParams).all) === "1", [list, o] = await Promise.all([reviewQueue(c, { open: !all }), options(t, l)]);
  return <><Head title={t("Employer answers")} sub={t("An approval by an employer is not a visa and not a placement. Handle each answer, then mark it as done.")} /><Tabs now={all ? "all" : "open"} items={[{ key: "open", label: t("To handle"), href: "/sharing/reviews" }, { key: "all", label: t("All"), href: "/sharing/reviews?all=1" }]} />
    {list.length ? <ul className="space-y-2">{list.map((x) => <li key={x.r.id} className="card flex flex-wrap items-start gap-3 py-3"><Photo doc={x.k.photoDocId} name={fullName(x.k)} /><div className="min-w-52 flex-1"><Link className="link" href={`/candidates/${x.k.id}?tab=applications`}>{fullName(x.k)}</Link> <span className="num text-xs text-mute">{x.k.ref}</span><div className="text-xs text-mute">{[x.employer, x.job, x.r.reviewerName, time(x.r.at, l)].filter(Boolean).join(" · ")}</div>{x.r.comment && <p dir="auto" className="mt-1">“{x.r.comment}”</p>}{x.appRef ? <div className="mt-1 text-xs text-mute">{x.appRef}: {o.stages.find((q) => q.v === x.stage)?.l}</div> : <div className="mt-1 text-xs text-amber-900">{t("There is no application for this employer yet.")} <Link className="link" href={`/candidates/${x.k.id}?tab=applications`}>{t("Create the application")}</Link></div>}</div><Status t={t} code={x.r.decision} map={DECISION} />{!x.r.handledAt && <Act action={handleReviewAction} data={{ id: x.r.id }}>{t("Mark as done")}</Act>}</li>)}</ul> : <Empty>{t(all ? "No answers yet." : "Everything is handled.")}</Empty>}</>;
}
