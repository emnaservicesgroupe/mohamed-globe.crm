import { asc } from "drizzle-orm";
import Link from "next/link";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { ROLE } from "@/lib/labels";
import { isStaff } from "@/lib/perms";
import { Badge, Card, Head, time } from "@/ui/kit";
import { PrintReport } from "@/ui/print-report";
export const metadata = { title: "Staff and roles" };
export default async function Page() {
  const { c, t, l } = await staffPage("staff.manage"), all = await db.select().from(s.users).orderBy(asc(s.users.name));
  const T2 = ({ list }: { list: typeof all }) => <div className="scroll-x"><table className="tbl"><thead><tr><th>{t("Name")}</th><th>{t("E-mail")}</th><th>{t("Role")}</th><th>{t("Last sign-in")}</th><th>{t("Two-step sign-in")}</th><th>{t("Status")}</th></tr></thead><tbody>{list.map((u) => <tr key={u.id}><td><Link className="link" href={`/staff/${u.id}`}>{u.name}</Link></td><td className="num">{u.email}</td><td>{t(ROLE[u.role])}</td><td>{time(u.lastLoginAt, l)}</td><td>{t(u.totpEnabled ? "Yes" : "No")}</td><td><Badge tone={u.status === "ACTIVE" ? "green" : "grey"}>{t(u.status === "ACTIVE" ? "Active" : "Disabled")}</Badge></td></tr>)}</tbody></table></div>;
  return <><Head title={t("Staff and roles")}>{c.perms.has("reports.view") && <PrintReport m="staff-performance" params={{ period: "month" }} label={t("Print / Report")} />}{c.user.role === "SUPER_ADMIN" && <Link className="btn" href="/staff/roles">{t("What each role may do")}</Link>}<Link className="btn btn-main" href="/staff/new">{t("Add an account")}</Link></Head><div className="space-y-4"><Card title={t("Employees")}><T2 list={all.filter((u) => isStaff(u.role))} /></Card><Card title={t("Agency, employer and candidate accounts")}>{all.some((u) => !isStaff(u.role)) ? <T2 list={all.filter((u) => !isStaff(u.role))} /> : <p className="text-mute">{t("No outside accounts yet.")}</p>}</Card></div></>;
}
