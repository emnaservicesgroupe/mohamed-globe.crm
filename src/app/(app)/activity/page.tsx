import { and, desc, eq, sql } from "drizzle-orm";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can, isUuid } from "@/server/core";
import { options } from "@/server/lists";
import { Filter } from "@/ui/client";
import { Card, Empty, Head, Pager, query, str, time, type SP } from "@/ui/kit";
export const metadata = { title: "Activity log" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("audit.view"), sp = await searchParams, who = isUuid(str(sp.who)) ? str(sp.who)! : undefined, q = str(sp.q), page = Math.max(1, Number(str(sp.page)) || 1), w = and(who ? eq(s.auditLogs.actorId, who) : undefined, q ? sql`concat_ws(' ', ${s.auditLogs.action}, ${s.auditLogs.summary}, ${s.auditLogs.actorLabel}) ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`}` : undefined);
  const [o, list, [{ n }]] = await Promise.all([options(t, l), db.select().from(s.auditLogs).where(w).orderBy(desc(s.auditLogs.id)).limit(60).offset((page - 1) * 60), db.select({ n: sql<number>`count(*)::int` }).from(s.auditLogs).where(w)]);
  const show = (v: unknown) => Object.entries((v ?? {}) as Record<string, unknown>).slice(0, 14).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : String(x)}`).join(" · ").slice(0, 700);
  return <><Head title={t("Activity log")} sub={t("Every important action, who did it and when. Nobody can change or delete these lines.")}>{can(c, "data.export") && <a className="btn" href="/api/export/audit">Excel</a>}</Head><div className="mb-4 flex flex-wrap items-end gap-2"><form className="min-w-56 flex-[2]"><label className="label" htmlFor="q">{t("Search")}</label><input id="q" name="q" defaultValue={q} className="input" /></form><Filter name="who" label={t("Person")} value={who} options={o.staff} /></div>
    <Card>{list.length ? <ul className="divide-y divide-line">{list.map((x) => <li key={x.id} className="py-2"><div className="grid gap-x-3 sm:grid-cols-[11rem_11rem_1fr]"><span className="text-mute">{time(x.at, l)}</span><span>{x.actorLabel}</span><span><b className="text-xs">{x.action.replace(/_/g, " ").toLowerCase()}</b> <span dir="auto">{x.summary}</span></span></div>{Boolean(x.before || x.after) && <details className="text-xs text-mute"><summary>{t("Details")}</summary>{Boolean(x.before) && <p className="break-words">{t("Before")}: {show(x.before)}</p>}{Boolean(x.after) && <p className="break-words">{t("After")}: {show(x.after)}</p>}</details>}</li>)}</ul> : <Empty>{t("Nothing here yet.")}</Empty>}</Card><Pager page={page} pages={Math.ceil(n / 60) || 1} total={n} t={t} href={(p) => query(sp, { page: p })} /></>;
}
