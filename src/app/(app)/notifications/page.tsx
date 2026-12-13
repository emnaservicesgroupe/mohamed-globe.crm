import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { readNotificationsAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { Act } from "@/ui/client";
import { Card, Empty, Head, time } from "@/ui/kit";
export default async function Page() { const { c, t, l } = await staffPage(), list = await db.select().from(s.notifications).where(eq(s.notifications.userId, c.user.id)).orderBy(desc(s.notifications.createdAt)).limit(100); return <><Head title={t("Notifications")}>{list.some((x) => !x.readAt) && <Act action={readNotificationsAction} className="btn">{t("Mark all as read")}</Act>}</Head><Card>{list.length ? <ul className="divide-y divide-line">{list.map((x) => <li key={x.id} className={`py-2.5 ${x.readAt ? "text-mute" : "font-medium"}`}>{x.href ? <Link className="link" href={x.href}>{t(x.title, x.vars ?? undefined)}</Link> : t(x.title, x.vars ?? undefined)}<div className="text-xs font-normal text-mute">{time(x.createdAt, l)}</div></li>)}</ul> : <Empty>{t("No notifications.")}</Empty>}</Card></>; }
