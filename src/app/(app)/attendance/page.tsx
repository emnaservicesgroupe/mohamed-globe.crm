import { and, desc, eq, gte, lte } from "drizzle-orm";
import { attendanceAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can, today } from "@/server/core";
import { Act } from "@/ui/client";
import { Card, day, Empty, Head, str, type SP } from "@/ui/kit";
export const metadata = { title: "Attendance" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage(), all = can(c, "staff.manage") || can(c, "payroll.manage"), q = str((await searchParams).month), m = /^\d{4}-(0[1-9]|1[0-2])$/.test(q ?? "") ? q! : today().slice(0, 7), last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
  const [list, [me]] = await Promise.all([db.select({ a: s.attendance, n: s.users.name }).from(s.attendance).innerJoin(s.users, eq(s.users.id, s.attendance.userId)).where(and(gte(s.attendance.day, `${m}-01`), lte(s.attendance.day, last), all ? undefined : eq(s.attendance.userId, c.user.id))).orderBy(desc(s.attendance.day), s.users.name), db.select().from(s.attendance).where(and(eq(s.attendance.userId, c.user.id), eq(s.attendance.day, today())))]);
  const hm = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Tirane" }).format(d) : "—");
  return <><Head title={t("Attendance")} sub={t(all ? "Everyone" : "Your own days")}>{!me?.outAt && <Act action={attendanceAction} className="btn btn-main">{t(me ? "Check out" : "Check in")}</Act>}</Head><form className="mb-4 flex items-end gap-2"><div><label className="label" htmlFor="m">{t("Month")}</label><input id="m" type="month" name="month" defaultValue={m} className="input" /></div><button className="btn">{t("Open")}</button></form><Card>{list.length ? <table className="tbl"><thead><tr><th>{t("Date")}</th><th>{t("Employee")}</th><th>{t("In")}</th><th>{t("Out")}</th><th className="!text-end">{t("Hours")}</th></tr></thead><tbody>{list.map(({ a, n }) => <tr key={a.id}><td>{day(a.day, l)}</td><td>{n}</td><td className="num">{hm(a.inAt)}</td><td className="num">{hm(a.outAt)}</td><td className="num text-end">{a.outAt ? ((a.outAt.getTime() - a.inAt.getTime()) / 36e5).toFixed(1) : "—"}</td></tr>)}</tbody></table> : <Empty>{t("No attendance in this month.")}</Empty>}</Card></>;
}
