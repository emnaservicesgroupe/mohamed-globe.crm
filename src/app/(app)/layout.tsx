import { and, eq, isNull, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { getT } from "@/i18n/server";
import { ROLE } from "@/lib/labels";
import type { Permission } from "@/lib/perms";
import { aiSettings } from "@/server/ai";
import { requireStaff } from "@/server/auth";
import { can } from "@/server/core";
import { waitingActions } from "@/server/tools";
import { Shell, type NavGroup } from "@/ui/shell";

/** Which menu line needs which permission. A hidden line is only comfort: every page and action checks again. */
const MENU: [string, [string, string, string, Permission[]][]][] = [
  ["Overview", [["/dashboard", "Dashboard", "gauge", []], ["/calendar", "Calendar and tasks", "calendar", []], ["/reports", "Reports and printing", "table", ["candidates.edit", "candidates.view_all", "finance.view", "reports.view", "partners.view"]]]],
  ["Recruitment", [["/candidates", "Candidates", "users", ["candidates.edit", "candidates.view_all"]], ["/applications", "Applications", "route", ["applications.edit", "candidates.view_all", "candidates.edit"]], ["/files", "Files to review", "file", ["documents.review"]], ["/sharing", "Employer links", "link", ["sharing.manage"]], ["/sharing/reviews", "Employer answers", "inbox", ["sharing.manage", "applications.edit"]]]],
  ["Partners and jobs", [["/partners/employers", "Employers", "building", ["partners.view"]], ["/partners/agencies", "Agencies", "handshake", ["partners.view"]], ["/partners/recruiters", "Recruitment companies", "globe", ["partners.view"]], ["/jobs", "Jobs", "briefcase", ["partners.view"]]]],
  ["Money", [["/finance", "Finance overview", "chart", ["finance.view"]], ["/finance/payments", "Payments", "wallet", ["finance.record"]], ["/finance/invoices", "Invoices", "receipt", ["finance.view", "finance.invoice"]], ["/finance/expenses", "Expenses", "cart", ["expenses.create", "expenses.approve"]], ["/finance/prices", "Price list", "tag", ["finance.price", "finance.view"]], ["/finance/payroll", "Payroll", "banknote", ["payroll.manage"]], ["/finance/reports", "Reports", "table", ["finance.view", "reports.view"]]]],
  ["Office", [["/messages", "Messages and campaigns", "mail", ["comms.send", "campaigns.manage"]], ["/staff", "Staff and roles", "idcard", ["staff.manage"]], ["/attendance", "Attendance", "clock", []], ["/activity", "Activity log", "history", ["audit.view"]], ["/settings", "Settings", "settings", ["settings.manage"]]]],
];
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const c = await requireStaff(), t = await getT();
  const groups: NavGroup[] = MENU.map(([title, items]) => ({ title: t(title), items: items.filter(([, , , p]) => !p.length || p.some((x) => can(c, x))).map(([href, label, icon]) => ({ href, label: t(label), icon })) })).filter((g) => g.items.length);
  const [[{ n }], waiting, ai] = await Promise.all([db.select({ n: sql<number>`count(*)::int` }).from(s.notifications).where(and(eq(s.notifications.userId, c.user.id), isNull(s.notifications.readAt))), can(c, "ai.use") ? waitingActions(c) : [], aiSettings()]);
  return <Shell groups={groups} user={{ name: c.user.name, role: t(ROLE[c.user.role]) }} unread={n} search={can(c, "candidates.edit") || can(c, "candidates.view_all")} ai={can(c, "ai.use") ? { on: ai.enabled, docs: ai.readDocuments && can(c, "candidates.edit") && can(c, "documents.upload"), waiting: waiting.map((w) => ({ id: w.id, summary: w.summary })) } : null}>{children}</Shell>;
}
