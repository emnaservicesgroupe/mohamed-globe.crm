"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { F, useT } from "./client";

type Opt = { v: string; l: string };
/** Records an arrived visa: the file and its details in one go. The button stays locked while it saves, so it cannot be saved twice. */
export function VisaForm({ apps, today }: { apps: Opt[]; today: string }) {
  const t = useT(), router = useRouter(), form = useRef<HTMLFormElement>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form ref={form} aria-label={t("Record the visa")} className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault(); if (busy) return; setBusy(true); setMsg(null);
      try {
        const r = await fetch("/api/visa", { method: "POST", body: new FormData(e.currentTarget) }), j = await r.json().catch(() => ({ error: t("The server cannot be reached. Nothing was saved") }));
        if (!r.ok || j.error) setMsg({ ok: false, text: j.error ?? t("The server cannot be reached. Nothing was saved") });
        else { setMsg({ ok: true, text: t(j.moved ? "The visa is saved. The application moved to “Visa Approved”." : "The visa is saved. The application keeps its stage.") }); form.current?.reset(); router.refresh(); }
      } catch { setMsg({ ok: false, text: t("The server cannot be reached. Nothing was saved") }); }
      setBusy(false);
    }}>
      <F name="applicationId" label={t("Application")} options={apps} value={apps[0]?.v} required />
      <div><label className="label" htmlFor="visa-file">{t("Visa file (PDF, JPG or PNG)")}</label><input id="visa-file" name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png" className="input" /></div>
      <F name="number" label={t("Visa number")} />
      <F name="issuedOn" type="date" label={t("Date of issue")} max={today} required />
      <F name="expiresOn" type="date" label={t("Expiry date")} required />
      <F name="note" label={t("Note")} />
      <div className="col-span-full flex flex-wrap items-center gap-3">
        <button className="btn btn-main" disabled={busy}>{busy ? t("Saving…") : t("Save the visa")}</button>
        {msg && <span role="status" className={msg.ok ? "text-green-700" : "text-red-700"}>{msg.text}</span>}
      </div>
    </form>
  );
}
