"use client";
// "Ask the candidate": choose e-mail or WhatsApp, the language, the documents, an optional note.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askCandidateAction } from "@/app/actions";
import { newKey, useT } from "./client";

type Opt = { v: string; l: string; missing: boolean };
export function AskForm({ candidateId, docs, email, phone, locale, last }: { candidateId: string; docs: Opt[]; email: string | null; phone: string | null; locale: string; last?: string | null }) {
  const t = useT(), router = useRouter(), [busy, start] = useTransition();
  const [channel, setChannel] = useState(email ? "EMAIL" : "WHATSAPP"), [done, setDone] = useState<{ ok?: string; error?: string; wa?: string | null } | null>(null);
  const langs = [["en", "English"], ["ar", "العربية"], ["fr", "Français"], ["sq", "Shqip"]];
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget); fd.set("idempotencyKey", newKey());
      setDone(null);
      start(async () => {
        const r = await askCandidateAction(fd).catch(() => ({ error: t("The server cannot be reached. Nothing was saved") }));
        setDone(r);
        if (r && "wa" in r && r.wa) window.open(r.wa, "_blank", "noopener");
        if (!r?.error) router.refresh();
      });
    }}>
      <input type="hidden" name="candidateId" value={candidateId} />
      <p className="text-sm text-mute">{t("The candidate gets a personal link to upload the files without an account. Each file arrives in Documents as waiting for review.")}</p>
      <fieldset><legend className="label">{t("Send by")}</legend><div className="grid gap-2 sm:grid-cols-2">
        {([["EMAIL", t("E-mail"), email], ["WHATSAPP", "WhatsApp", phone]] as const).map(([v, label, to]) => <label key={v} className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 ${channel === v ? "border-navy bg-sky ring-1 ring-navy" : "border-line"} ${to ? "cursor-pointer" : "opacity-50"}`}>
          <input type="radio" name="channel" value={v} checked={channel === v} disabled={!to} onChange={() => setChannel(v)} className="accent-navy" />
          <span className="flex-1"><b>{label}</b><span className="block truncate text-xs text-mute" dir="ltr">{to ?? t("Not provided")}</span></span>
        </label>)}
      </div></fieldset>
      <div><label className="label" htmlFor="ask-lang">{t("Message language")}</label><select id="ask-lang" name="locale" className="input" defaultValue={locale}>{langs.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <fieldset><legend className="label">{t("Documents to ask for")}</legend><div className="grid gap-2 sm:grid-cols-2">
        {docs.map((d) => <label key={d.v} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2">
          <input type="checkbox" name="categories" value={d.v} defaultChecked={d.missing} className="size-4 accent-navy" />
          <span className="flex-1">{d.l}</span>{d.missing && <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-800">{t("Missing")}</span>}
        </label>)}
      </div></fieldset>
      <div><label className="label" htmlFor="ask-note">{t("Personal note (optional)")}</label><textarea id="ask-note" name="note" rows={3} maxLength={1000} className="input" dir="auto" /><p className="hint">{t("Added to the message as written, in any language.")}</p></div>
      <p className="rounded bg-sky px-3 py-2 text-sm">{t("The link works for 24 hours. Sending a new link stops the previous one.")}{last && <> {t("Last link sent")}: {last}</>}</p>
      {done?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-red-800 ring-1 ring-red-200">{done.error}</p>}
      {done?.ok && <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-green-800 ring-1 ring-green-200">{done.ok}{done.wa && <> · <a className="link" href={done.wa} target="_blank" rel="noreferrer">{t("Open WhatsApp")}</a></>}</p>}
      <div className="flex justify-end"><button type="submit" className="btn btn-main" disabled={busy}>{busy ? "…" : t(channel === "EMAIL" ? "Send the e-mail" : "Prepare the WhatsApp message")}</button></div>
    </form>
  );
}
