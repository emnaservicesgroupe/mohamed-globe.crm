"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { localeAction } from "@/app/actions";
import { LOCALE_NAME } from "@/lib/labels";
import { useLocale, useT } from "./client";
export function Lang({ className = "" }: { className?: string }) {
  const l = useLocale(), t = useT(), router = useRouter(), [busy, start] = useTransition();
  return <select aria-label={t("Language")} className={`rounded-md border border-line bg-white px-2 py-1 text-navy ${className}`} value={l} disabled={busy} onChange={(e) => { const fd = new FormData(); fd.set("locale", e.target.value); start(async () => { await localeAction(fd); router.refresh(); }); }}>{Object.entries(LOCALE_NAME).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>;
}
