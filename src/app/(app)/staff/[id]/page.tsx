import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { resetPasswordAction, userStatusAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { ROLE } from "@/lib/labels";
import { isStaff } from "@/lib/perms";
import { isUuid } from "@/server/core";
import { rangeOf, staffPerformance } from "@/server/reports";
import { userLists } from "@/server/user-lists";
import { Act, ActionForm, F, Pop, Save } from "@/ui/client";
import { Badge, Card, Facts, Head, time } from "@/ui/kit";
import { UserForm } from "@/ui/user-form";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { c, t, l } = await staffPage("staff.manage"), { id } = await params, [u] = isUuid(id) ? await db.select().from(s.users).where(eq(s.users.id, id)) : []; if (!u) notFound();
  const [x, perf, log] = await Promise.all([userLists(c, t, l), isStaff(u.role) && c.perms.has("reports.view") ? staffPerformance(c, rangeOf("month")) : [], db.select().from(s.auditLogs).where(eq(s.auditLogs.actorId, id)).orderBy(desc(s.auditLogs.id)).limit(40)]), pr = perf.find((q) => q.id === id);
  const { passwordHash: _a, totpSecretEnc: _b, totpLastStep: _d, ...v } = u, boss = u.role !== "SUPER_ADMIN" || c.user.role === "SUPER_ADMIN";
  return <><Head title={u.name} sub={<span className="flex gap-2">{t(ROLE[u.role])}<Badge tone={u.status === "ACTIVE" ? "green" : "grey"}>{t(u.status === "ACTIVE" ? "Active" : "Disabled")}</Badge></span>}>{boss && <Pop className="btn" label={t("New password")} title={t("New password")}><ActionForm action={resetPasswordAction} className="space-y-3"><input type="hidden" name="id" value={id} /><F name="password" label={t("New password")} required autoComplete="off" hint={t("It signs the person out everywhere and switches two-step sign-in off.")} /><Save /></ActionForm></Pop>}{boss && id !== c.user.id && <Act action={userStatusAction} data={{ id, to: u.status === "ACTIVE" ? "DISABLED" : "ACTIVE" }} className={u.status === "ACTIVE" ? "btn btn-red" : "btn"} ask={t(u.status === "ACTIVE" ? "Disable this account? The person is signed out at once." : "Enable this account?")}>{t(u.status === "ACTIVE" ? "Disable" : "Enable")}</Act>}</Head>
    {boss && <UserForm v={v} {...x} />}<div className="mt-4 grid gap-4 lg:grid-cols-2">{pr && <Card title={t("Work this month")}><Facts cols={3} rows={[[t("Candidates added"), pr.added], [t("Applications"), pr.applications], [t("Stage moves"), pr.moves], [t("Completed"), pr.completed], [t("Tasks done"), pr.tasks], [t("Tasks late"), pr.overdue]]} /></Card>}<Card title={t("Last actions")}><ul className="space-y-1">{log.map((q) => <li key={q.id}><span className="text-xs text-mute">{time(q.at, l)}</span> {q.action.replace(/_/g, " ").toLowerCase()} {q.summary}</li>)}</ul></Card></div></>;
}
