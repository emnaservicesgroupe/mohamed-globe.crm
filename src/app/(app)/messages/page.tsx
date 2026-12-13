import { and, desc, eq, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import * as L from "@/lib/labels";
import { can } from "@/server/core";
import { fullName } from "@/server/people";
import { candidateScope } from "@/server/scope";
import { Badge, Card, Empty, Head, Status, time } from "@/ui/kit";
export const metadata = { title: "Messages and campaigns" };
export default async function Page() {
  const { c, t, l } = await staffPage("comms.send", "campaigns.manage"), camp = can(c, "campaigns.manage");
  const [list, msgs] = await Promise.all([camp ? db.select({ p: s.campaigns, sent: sql<number>`(select count(*)::int from communications x where x.campaign_id = campaigns.id and x.status = 'SENT')`, all: sql<number>`(select count(*)::int from communications x where x.campaign_id = campaigns.id)` }).from(s.campaigns).orderBy(desc(s.campaigns.createdAt)).limit(100) : [],
    db.select({ m: s.communications, k: s.candidates, e: s.employers.name, a: s.agencies.name, r: s.recruiters.name, by: s.users.name }).from(s.communications).leftJoin(s.candidates, eq(s.candidates.id, s.communications.candidateId)).leftJoin(s.employers, eq(s.employers.id, s.communications.employerId)).leftJoin(s.agencies, eq(s.agencies.id, s.communications.agencyId)).leftJoin(s.recruiters, eq(s.recruiters.id, s.communications.recruiterId)).leftJoin(s.users, eq(s.users.id, s.communications.createdBy)).where(and(isNull(s.communications.campaignId), sql`(${s.communications.candidateId} is null or ${candidateScope(c) ?? sql`true`})`)).orderBy(desc(s.communications.createdAt)).limit(100)]);
  return <><Head title={t("Messages and campaigns")} sub={t("Single messages are written from the file of a candidate or company.")}>{camp && <Link className="btn btn-main" href="/messages/new">{t("New campaign")}</Link>}</Head>
    <div className="grid gap-4 xl:grid-cols-2">{camp && <Card title={t("E-mail campaigns")}>{list.length ? <ul className="divide-y divide-line">{list.map((x) => <li key={x.p.id} className="flex items-center gap-3 py-2"><div className="flex-1"><Link className="link" href={`/messages/${x.p.id}`}>{x.p.name}</Link><div className="text-xs text-mute">{time(x.p.createdAt, l)}</div></div>{x.all > 0 && <span className="num">{x.sent} / {x.all}</span>}<Status t={t} code={x.p.status} map={L.CAMP_STATUS} /></li>)}</ul> : <Empty>{t("No campaigns yet. The New Year greeting is ready as a text in four languages.")}</Empty>}</Card>}
      <Card title={t("Last contacts")}>{msgs.length ? <ul className="divide-y divide-line">{msgs.map((x) => <li key={x.m.id} className="py-2"><div className="flex flex-wrap items-center gap-2"><Badge>{t(L.CHANNEL[x.m.channel])}</Badge>{x.k ? <Link className="link" href={`/candidates/${x.k.id}?tab=messages`}>{fullName(x.k)}</Link> : <span>{x.e ?? x.a ?? x.r}</span>}<Status t={t} code={x.m.status} map={L.MAIL_STATUS} /><span className="ms-auto text-xs text-mute">{time(x.m.createdAt, l)} · {x.by}</span></div><div className="truncate" dir="auto">{x.m.subject ?? x.m.body}</div></li>)}</ul> : <p className="text-mute">{t("No contacts yet.")}</p>}</Card></div></>;
}
