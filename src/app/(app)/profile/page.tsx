import { and, desc, eq, isNull } from "drizzle-orm";
import { changePasswordAction, revokeTokenAction, tokenAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { ROLE } from "@/lib/labels";
import { can } from "@/server/core";
import { toolsFor } from "@/server/tools";
import { Act, ActionForm, F, Save } from "@/ui/client";
import { Badge, Card, Facts, Head, time } from "@/ui/kit";
import { Lang } from "@/ui/lang";
import { TwoStep } from "@/ui/two-step";
export const metadata = { title: "My account" };
export default async function Page() {
  const { c, t, l } = await staffPage(), ai = can(c, "ai.use"), keys = ai ? await db.select().from(s.apiTokens).where(and(eq(s.apiTokens.userId, c.user.id), isNull(s.apiTokens.revokedAt))).orderBy(desc(s.apiTokens.createdAt)) : [], base = (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
  return <><Head title={t("My account")} /><div className="grid gap-4 lg:grid-cols-2"><Card title={t("Details")}><Facts rows={[[t("Name"), c.user.name], [t("E-mail"), c.user.email], [t("Role"), t(ROLE[c.user.role])], [t("Language"), <Lang key="l" />]]} /></Card><Card title={t("Two-step sign-in")}><TwoStep on={c.user.totpEnabled} /></Card>
    <Card title={t("Change password")}><ActionForm action={changePasswordAction} className="space-y-3"><F name="current" type="password" label={t("Current password")} required autoComplete="current-password" /><F name="next" type="password" label={t("New password")} hint={t("At least 10 characters with letters and numbers")} required autoComplete="new-password" /><F name="again" type="password" label={t("New password again")} required autoComplete="new-password" /><Save /></ActionForm></Card>
    {ai && <Card title={t("Access keys for other AI programs (MCP)")}><p className="mb-3 text-mute">{t("With a key, an AI program such as Claude can use the CRM as you, with the same limits. Important actions still wait for your confirmation here.")}</p><code className="num mb-3 block rounded bg-sky p-2 text-xs">{base}/api/mcp</code>{keys.map((k) => <div key={k.id} className="flex items-center gap-2 border-b border-line py-2"><div className="flex-1"><b>{k.name}</b><div className="text-xs text-mute">{t("Works until")} {time(k.expiresAt, l)} · {t("Last used")}: {time(k.lastUsedAt, l)} · {k.tools.length ? t("{n} tools", { n: k.tools.length }) : t("All my tools")}</div></div>{k.expiresAt < new Date() && <Badge>{t("Expired")}</Badge>}<Act action={revokeTokenAction} data={{ id: k.id }} className="btn btn-sm btn-red">{t("Stop")}</Act></div>)}
      <ActionForm action={tokenAction} className="mt-3 space-y-3"><div className="grid grid-cols-2 gap-3"><F name="name" label={t("Name of the program")} required /><F name="days" type="number" min="1" max="365" label={t("Works for how many days")} value="30" required /></div><details><summary className="text-navy">{t("Allow only some tools")}</summary>{toolsFor(c).map((x) => <label key={x.name} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="tools" value={x.name} className="accent-navy" /><span className="num">{x.name}</span>{x.kind === "CONFIRM" && <Badge tone="gold">{t("needs confirmation")}</Badge>}</label>)}</details><Save>{t("Create the key")}</Save></ActionForm></Card>}</div></>;
}
