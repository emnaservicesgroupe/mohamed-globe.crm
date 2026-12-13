import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { confirmCampaignAction, resumeCampaignAction, testCampaignAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import * as L from "@/lib/labels";
import { getSetting, isUuid } from "@/server/core";
import { campaignLists } from "@/server/campaign-lists";
import { audience, campaignStats, fill, MAIL_DEFAULT } from "@/server/mail";
import type { CandidateFilter } from "@/server/people";
import { Act, ActionForm, F, Save } from "@/ui/client";
import { CampaignForm } from "@/ui/campaign-form";
import { Card, Facts, Head, Note, Status, time } from "@/ui/kit";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { c, t, l } = await staffPage("campaigns.manage"), { id } = await params, [p] = isUuid(id) ? await db.select().from(s.campaigns).where(eq(s.campaigns.id, id)) : []; if (!p) notFound();
  const draft = p.status === "DRAFT", [a, st, x, cfg, bad] = await Promise.all([draft ? audience(c, p.filter as CandidateFilter) : null, campaignStats(id), campaignLists(t, l), getSetting("mail", MAIL_DEFAULT), db.select({ to: s.communications.toAddress, e: s.communications.error, st: s.communications.status }).from(s.communications).where(and(eq(s.communications.campaignId, id))).orderBy(asc(s.communications.createdAt)).limit(500)]);
  const who = a?.eligible[0], lang = (["en", "ar", "fr", "sq"] as const).filter((q) => p.content[q]?.subject);
  return <><Head title={p.name} sub={<Status t={t} code={p.status} map={L.CAMP_STATUS} />} />
    {draft && a ? <>
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title={t("1. Who receives it")}><div className="num text-3xl font-bold text-navy">{a.eligible.length}</div><p className="text-mute">{t("people will receive this e-mail")}</p><div className="mt-3"><Facts rows={[[t("Match the choice"), a.matched], [t("No e-mail address"), a.noEmail], [t("Wrong e-mail address"), a.invalid], [t("Did not agree to e-mails"), a.noConsent], [t("Unsubscribed"), a.unsubscribed], [t("Same address twice"), a.duplicate]]} /></div></Card>
        <Card title={t("2. Send yourself a test")}><ActionForm action={testCampaignAction} className="space-y-3"><input type="hidden" name="id" value={id} /><F name="to" type="email" label={t("E-mail")} value={c.user.email} required /><Save>{t("Send the test")}</Save></ActionForm>{p.testedAt && <p className="hint">{t("Last test")}: {time(p.testedAt, l)}</p>}</Card>
        <Card title={t("3. Send to everyone")}>{cfg.mode !== "SMTP" && <div className="mb-3"><Note>{t(cfg.mode === "OFF" ? "E-mail is switched off in Settings. Nothing can be sent." : "Test mode: the e-mails are saved on this computer and not really sent.")}</Note></div>}{!p.testedAt ? <p className="text-mute">{t("Send yourself a test first")}</p> : a.eligible.length ? <ActionForm action={confirmCampaignAction} className="space-y-3" ask={t("Send this e-mail to {n} people now? This cannot be undone.", { n: a.eligible.length })}><input type="hidden" name="id" value={id} /><input type="hidden" name="count" value={a.eligible.length} /><F name="typed" inputMode="numeric" label={t("Type {n} to confirm", { n: a.eligible.length })} required autoComplete="off" /><Save className="btn btn-gold">{t("Send to {n} people", { n: a.eligible.length })}</Save></ActionForm> : <p className="text-mute">{t("Nobody can receive this e-mail")}</p>}</Card></div>
      {lang.length > 0 && <Card title={t("Preview")} className="mb-4"><div className="grid gap-3 lg:grid-cols-2">{lang.map((q) => { const k = who ?? { firstName: "…", lastName: "", ref: "GB-…" }; return <div key={q} dir={q === "ar" ? "rtl" : "ltr"} lang={q} className="rounded-md border border-line p-3"><b>{fill(p.content[q]!.subject, k)}</b><p className="mt-2 whitespace-pre-wrap">{fill(p.content[q]!.body, k)}</p></div>; })}</div></Card>}
      <h2 className="mb-2">{t("Edit the draft")}</h2><CampaignForm key={p.testedAt ? "t" : "n"} id={id} name={p.name} content={p.content} filter={p.filter as Record<string, string>} {...x} /></>
    : <div className="space-y-4"><Card title={t("Result")} right={p.status === "SENDING" && <Act action={resumeCampaignAction} data={{ id }}>{t("Continue sending")}</Act>}><Facts cols={3} rows={[[t("Confirmed on"), time(p.confirmedAt, l)], [t("People"), p.confirmedCount], ...Object.entries(st).map(([k, n]) => [t(L.MAIL_STATUS[k] ?? k), n] as [string, number])]} /></Card><Card title={t("Each e-mail")}><div className="scroll-x"><table className="tbl"><tbody>{bad.map((r, i) => <tr key={i}><td className="num">{r.to}</td><td><Status t={t} code={r.st} map={L.MAIL_STATUS} /></td><td className="text-mute">{r.e && t(r.e)}</td></tr>)}</tbody></table></div></Card></div>}</>;
}
