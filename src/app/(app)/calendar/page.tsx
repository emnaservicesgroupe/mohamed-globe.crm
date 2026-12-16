import { and, eq, gte, sql } from "drizzle-orm";
import Link from "next/link";
import { closeTaskAction, taskAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import * as L from "@/lib/labels";
import { can, today } from "@/server/core";
import { listTasks } from "@/server/business";
import { mapOptions, options } from "@/server/lists";
import { fullName } from "@/server/people";
import { candidateScope } from "@/server/scope";
import { Act, ActionForm, F, Pop, Save } from "@/ui/client";
import { Badge, Card, day, Head, Status, str, Tabs, time, type SP } from "@/ui/kit";
import { PrintReport } from "@/ui/print-report";
export const metadata = { title: "Calendar and tasks" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage(), tab = str((await searchParams).tab) ?? "open", team = can(c, "candidates.view_all"), mine = tab !== "team";
  const [o, tasks, ints, proc] = await Promise.all([options(t, l), listTasks(c, { status: tab === "done" ? "DONE" : "OPEN", mine }),
    db.select({ i: s.interviews, k: s.candidates, a: s.applications }).from(s.interviews).innerJoin(s.applications, eq(s.applications.id, s.interviews.applicationId)).innerJoin(s.candidates, eq(s.candidates.id, s.applications.candidateId)).where(and(candidateScope(c), sql`(${s.interviews.status} = 'REQUESTED' or (${s.interviews.status} = 'SCHEDULED' and ${s.interviews.startsAt} > now() - interval '1 day'))`)).orderBy(sql`${s.interviews.startsAt} nulls first`).limit(100),
    db.select({ p: s.procedures, k: s.candidates }).from(s.procedures).innerJoin(s.applications, eq(s.applications.id, s.procedures.applicationId)).innerJoin(s.candidates, eq(s.candidates.id, s.applications.candidateId)).where(and(candidateScope(c), gte(s.procedures.happensOn, today()))).orderBy(s.procedures.happensOn).limit(100)]);
  return <>
    <Head title={t("Calendar and tasks")}><PrintReport m="interviews" params={{ period: "today", preset: "today" }} label={t("Today's interviews")} /><Pop className="btn btn-main" label={t("Add a task")} title={t("Add a task")}><ActionForm action={taskAction} className="grid gap-3 sm:grid-cols-2"><F name="title" label={t("What must be done")} required wide /><F name="kind" label={t("Type")} value="TASK" required options={mapOptions(t, L.TASK_KIND)} /><F name="priority" label={t("Priority")} value="NORMAL" required options={mapOptions(t, L.PRIORITY)} /><F name="dueAt" type="datetime-local" label={t("When")} /><F name="assignedTo" label={t("Who")} options={o.staff} empty={t("Me")} /><F name="detail" label={t("Details")} rows={3} wide /><div className="col-span-full"><Save /></div></ActionForm></Pop></Head>
    <Tabs now={tab} items={[{ key: "open", label: t("My tasks"), href: "/calendar" }, ...(team ? [{ key: "team", label: t("Everyone"), href: "/calendar?tab=team" }] : []), { key: "done", label: t("Done"), href: "/calendar?tab=done" }]} />
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t("Tasks")}>{tasks.length ? <ul className="divide-y divide-line">{tasks.map((x) => <li key={x.t.id} className="flex items-start gap-3 py-2.5"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 font-medium">{x.t.title}{x.t.priority === "HIGH" && <Badge tone="red">{t("High")}</Badge>}{x.t.kind !== "TASK" && <Badge tone="blue">{t(L.TASK_KIND[x.t.kind])}</Badge>}</div>{x.t.detail && <p className="text-mute" dir="auto">{x.t.detail}</p>}<div className="text-xs text-mute">{x.t.dueAt ? <span className={x.t.status === "OPEN" && x.t.dueAt < new Date() ? "font-semibold text-red-700" : ""}>{time(x.t.dueAt, l)}</span> : t("No date")} · {x.staff}{x.candidate && <> · <Link className="link" href={`/candidates/${x.candidate.id}`}>{fullName(x.candidate)}</Link></>}</div></div>{x.t.status === "OPEN" ? <Act action={closeTaskAction} data={{ id: x.t.id, to: "DONE" }}>{t("Done")}</Act> : <Act action={closeTaskAction} data={{ id: x.t.id, to: "OPEN" }}>{t("Open again")}</Act>}</li>)}</ul> : <p className="text-mute">{t("No open tasks.")}</p>}</Card>
      <div className="space-y-4"><Card title={t("Interviews")}>{ints.length ? <ul className="divide-y divide-line">{ints.map((x) => <li key={x.i.id} className="py-2"><Status t={t} code={x.i.status} map={L.INT_STATUS} /> {x.i.startsAt ? time(x.i.startsAt, l) : t("Choose the date")} · <Link className="link" href={`/candidates/${x.k.id}?tab=applications`}>{fullName(x.k)}</Link><div className="text-xs text-mute">{t(L.INT_MODE[x.i.mode])}{x.i.location && ` · ${x.i.location}`}{x.i.note && ` · ${x.i.note}`}</div></li>)}</ul> : <p className="text-mute">{t("No interviews planned.")}</p>}</Card>
        <Card title={t("Embassy, visa and travel dates")}>{proc.length ? <ul className="divide-y divide-line">{proc.map((x) => <li key={x.p.id} className="py-2">{day(x.p.happensOn, l)} · <b>{t(L.PROC[x.p.kind])}</b> · <Link className="link" href={`/candidates/${x.k.id}?tab=applications`}>{fullName(x.k)}</Link></li>)}</ul> : <p className="text-mute">{t("Nothing planned.")}</p>}</Card></div>
    </div></>;
}
