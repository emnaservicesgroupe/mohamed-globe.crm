import type { Metadata } from "next";
import { cookies } from "next/headers";
import Image from "next/image";
import { openGateAction, otpAction } from "@/app/actions";
import { getLocale, getT } from "@/i18n/server";
import { db, s } from "@/db";
import { eq } from "drizzle-orm";
import { company, sha256, toAppError } from "@/server/core";
import { employerView, gate, logShare } from "@/server/sharing";
import { ActionForm, F, Save } from "@/ui/client";
import { EmployerList } from "@/ui/employer";
import { Empty, time } from "@/ui/kit";
import { Lang } from "@/ui/lang";
export const metadata: Metadata = { title: "Candidates", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, t = await getT(), l = await getLocale(), co = await company();
  const g = await gate(token, (await cookies()).get(`gb_share_${sha256(token).slice(0, 12)}`)?.value).catch((e) => { if (toAppError(e).status === 404) return null; throw e; });
  const top = <header className="border-b-2 border-gold bg-navy text-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3"><span className="inline-flex rounded-md bg-white px-2 py-1.5"><Image src="/brand/gb-logo.png" alt="Globe Bridge Solutions" width={234} height={40} priority /></span><span className="text-xs text-[#d9b877]">{t("International recruitment")}</span><span className="ms-auto"><Lang /></span></div></header>;
  if (!g) return <>{top}<main className="mx-auto max-w-xl p-6"><Empty>{t("This link does not work any more. Please ask Globe Bridge Solutions for a new one.")}<br />{co.email}</Empty></main></>;
  if (!g.ok) return <>{top}<main className="mx-auto max-w-sm p-6"><div className="card"><h1 className="mb-3">{t("Private candidate list")}</h1>{g.needOtp && g.sessionId ? <ActionForm key="otp" action={otpAction} className="space-y-3"><p>{t("We sent a code to your e-mail address.")}</p><input type="hidden" name="token" value={token} /><F name="code" label={t("Code")} inputMode="numeric" autoComplete="one-time-code" required /><Save>{t("Continue")}</Save></ActionForm> : <ActionForm key="pw" action={openGateAction} className="space-y-3"><input type="hidden" name="token" value={token} />{g.needPassword ? <F name="password" type="password" label={t("Password")} required autoComplete="off" /> : <p>{t("We will send a code to your e-mail address.")}</p>}<Save>{t(g.needPassword ? "Open" : "Send the code")}</Save></ActionForm>}</div></main></>;
  await logShare(g.link.id, "OPENED");
  const list = await employerView(g.link), [e] = await db.select({ name: s.employers.name }).from(s.employers).where(eq(s.employers.id, g.link.employerId));
  return <>{top}<main className="mx-auto max-w-6xl p-4"><h1>{g.link.title}</h1><p className="mb-3 text-mute">{e?.name} · {t("Works until")} {time(g.link.expiresAt, l)}</p>{g.link.message && <p dir="auto" className="mb-4 whitespace-pre-wrap">{g.link.message}</p>}{list.length ? <EmployerList token={token} list={list} contact={g.link.contactName ?? ""} download={g.link.allowDownload} /> : <Empty>{t("No candidates are available at the moment.")}</Empty>}<footer className="py-8 text-xs text-mute">{t("Confidential. Please do not forward this link. Your approval does not yet mean a visa or a contract.")} {co.email}</footer></main></>;
}
