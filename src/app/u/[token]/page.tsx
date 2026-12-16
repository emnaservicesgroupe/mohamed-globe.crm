// The candidate's personal upload page: no account, only the documents that were asked for, for 24 hours.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Image from "next/image";
import { getT, LOCALES } from "@/i18n/server";
import type { Locale } from "@/i18n/core";
import * as L from "@/lib/labels";
import { company, toAppError } from "@/server/core";
import { DOC_CATEGORIES, type DocCategory } from "@/server/files";
import { requestByToken } from "@/server/requests";
import { Upload } from "@/ui/client";
import { Empty, Status } from "@/ui/kit";
import { Lang } from "@/ui/lang";

export const metadata: Metadata = { title: "Send your documents", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, co = await company();
  const r = await requestByToken(token).catch((e) => { if (toAppError(e).status === 404) return null; throw e; });
  // The language chosen on the page wins; otherwise the language the message was sent in.
  const picked = (await cookies()).get("gb_lang")?.value as Locale | undefined, l: Locale = picked && LOCALES.includes(picked) ? picked : ((r?.request.locale as Locale) ?? "en"), t = await getT(l);
  const top = <header className="border-b-2 border-gold bg-navy text-white"><div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3"><span className="inline-flex rounded-md bg-white px-2 py-1.5"><Image src="/brand/gb-logo.png" alt="Globe Bridge Solutions" width={234} height={40} priority /></span><span className="ms-auto"><Lang /></span></div></header>;
  if (!r) return <div dir={l === "ar" ? "rtl" : "ltr"}>{top}<main className="mx-auto max-w-xl p-6"><Empty>{t("This link does not work any more. Please ask Globe Bridge Solutions for a new one.")}<br />{co.email}</Empty></main></div>;
  const until = new Intl.DateTimeFormat(l === "sq" ? "sq-AL" : l, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Tirane" }).format(r.request.expiresAt);
  return (
    <div dir={l === "ar" ? "rtl" : "ltr"}>
      {top}
      <main className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        <div className="card">
          <h1 className="text-xl font-bold text-navy" dir="auto">{t("Hello {name},", { name: r.firstName })}</h1>
          <p className="mt-2">{t("Please send the documents below. Each file is checked by our team.")}</p>
          {r.request.note && <p className="mt-3 rounded bg-sky p-3 whitespace-pre-wrap" dir="auto">{r.request.note}</p>}
          <p className="mt-3 text-sm text-mute">{t("This link works until {date}.", { date: until })} {t("PDF, JPG and PNG up to 25 MB; videos up to 300 MB.")}</p>
        </div>
        <ul className="space-y-3">{r.request.categories.map((cat) => {
          const def = DOC_CATEGORIES[cat as DocCategory], got = r.received.filter((x) => x.category === cat);
          return <li key={cat} className="card flex flex-wrap items-center gap-3">
            <span aria-hidden className={`inline-flex size-8 items-center justify-center rounded-full text-white ${got.length ? "bg-green-600" : "bg-red-600"}`}>{got.length ? "✓" : "✕"}</span>
            <div className="min-w-0 flex-1"><div className="font-semibold">{t(def?.label ?? cat)}</div>{got.map((g) => <div key={g.fileName} className="flex flex-wrap items-center gap-2 text-sm text-mute"><span dir="auto" className="truncate">{g.fileName}</span><Status t={t} code={g.status} map={L.DOC_STATUS} /></div>)}</div>
            <Upload url={`/api/u/${token}`} data={{ category: cat }} accept={def?.kind === "video" ? ".mp4,.mov,.webm" : def?.kind === "image" ? ".jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png"} label={t(got.length ? "Send another file" : "Choose a file")} multiple />
          </li>;
        })}</ul>
        <p className="text-center text-xs text-mute">{co.name} · {co.email}</p>
      </main>
    </div>
  );
}
