"use client";
import { MessageCircle, Send, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chatAction, decideActionAction } from "@/app/actions";
import { useT } from "./client";

export type AiState = { on: boolean; docs: boolean; waiting: { id: string; summary: string }[] };
type Msg = { role: "user" | "assistant"; text: string };
type Report = { candidate: { id: string; ref: string } | null; extraction: { fields: Record<string, { value: string; confidence: string; check?: string }>; files: { name: string; type: string; read: boolean; problems: string[]; mrz?: string }[]; conflicts: string[] }; duplicates: { ref: string; name: string; id: string; why: string[]; strong: boolean; visible: boolean }[]; dropped: string[]; filed: number };
export function Assistant({ state }: { state: AiState }) {
  const t = useT(), router = useRouter(), [open, setOpen] = useState(false), [list, setList] = useState<Msg[]>([]), [waiting, setWaiting] = useState(state.waiting), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [rep, setRep] = useState<Report | null>(null), files = useRef<File[]>([]), end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [list, busy, rep, waiting]);
  const ask = async (text: string) => {
    const next: Msg[] = [...list, { role: "user", text }]; setList(next); setErr(""); setBusy(t("Thinking…"));
    const r = await chatAction(next.slice(-20)).catch(() => ({ error: t("The server cannot be reached. Nothing was saved") }) as Awaited<ReturnType<typeof chatAction>>); setBusy("");
    if (r.error) { setErr(r.error); return; }
    setList([...next, { role: "assistant", text: r.text ?? "" }]); if (r.waiting?.length) setWaiting((w) => [...w, ...r.waiting!]); router.refresh();
  };
  const read = async (similar = false) => {
    setErr(""); setRep(null); setBusy(t("Reading the documents. This can take a minute…"));
    const fd = new FormData(); for (const f of files.current) fd.append("files", f); if (similar) fd.set("allowSimilar", "1");
    const r = await fetch("/api/intake", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ error: t("The server cannot be reached. Nothing was saved") })); setBusy("");
    if (r.error) setErr(r.error); else { setRep(r); router.refresh(); }
  };
  const decide = async (id: string, to: string) => { const fd = new FormData(); fd.set("id", id); fd.set("to", to); setErr(""); const r = await decideActionAction(fd); setWaiting((w) => w.filter((x) => x.id !== id)); if (r?.error) setErr(r.error); else if (r?.ok) setList((l) => [...l, { role: "assistant", text: `✓ ${r.ok}` }]); router.refresh(); };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="no-print btn btn-gold fixed end-4 bottom-4 z-30 rounded-full px-4 shadow-lg"><MessageCircle size={18} aria-hidden />{t("Assistant")}{waiting.length > 0 && <span className="rounded-full bg-red-700 px-1.5 text-xs text-white">{waiting.length}</span>}</button>;
  return (
    <section aria-label={t("Assistant")} className="no-print fixed inset-x-2 bottom-2 z-40 flex max-h-[85vh] flex-col rounded-xl border border-line bg-white shadow-2xl sm:inset-x-auto sm:end-4 sm:bottom-4 sm:h-[620px] sm:w-[400px]">
      <div className="flex items-center justify-between rounded-t-xl bg-navy px-4 py-2.5 text-white"><span className="font-semibold">{t("Assistant")}</span><button type="button" onClick={() => setOpen(false)} aria-label={t("Close")} className="p-1"><X size={18} /></button></div>
      <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
        {!state.on && <p className="rounded-md bg-amber-50 p-3 text-amber-900">{t("The AI assistant is not set up yet. The manager adds a key in Settings → AI")}</p>}
        {state.on && !list.length && !rep && <p className="text-mute">{t("Ask about candidates, jobs, stages or balances. The assistant only sees what you may see, and asks you before anything important.")}</p>}
        {list.map((m, i) => <div key={i} dir="auto" className={`rounded-lg px-3 py-2 whitespace-pre-wrap ${m.role === "user" ? "ms-8 bg-navy text-white" : "me-4 bg-sky"}`}>{m.text}</div>)}
        {rep && <div className="space-y-2 rounded-lg border border-line p-3">
          {rep.candidate ? <p className="font-semibold">{t("Draft {ref} was created. Check it and accept it.", { ref: rep.candidate.ref })} <Link className="link" href={`/candidates/${rep.candidate.id}`} onClick={() => setOpen(false)}>{t("Open the draft")}</Link></p> : rep.duplicates.length ? <div><p className="font-semibold">{t("No candidate was created: this person may already exist.")}</p>{rep.duplicates.map((d, i) => <p key={i}>{d.visible ? <Link className="link" href={`/candidates/${d.id}`}>{d.ref} {d.name}</Link> : t("A file you cannot open")} · {d.why.map((w) => t(w)).join(", ")}</p>)}{!rep.duplicates.some((d) => d.strong) && <button type="button" className="btn btn-sm mt-2" onClick={() => read(true)}>{t("This is another person: create a draft")}</button>}</div> : <p className="font-semibold">{t("No name could be read. Add the candidate by hand.")}</p>}
          {rep.extraction.files.map((f) => <p key={f.name} className="text-xs"><b dir="auto">{f.name}</b>: {f.read ? t("read") : t("not read")}{f.mrz && ` · ${t(f.mrz === "OK" ? "Passport check digits are correct" : f.mrz === "FAILED" ? "Passport check digits do not match" : "The machine lines of the passport could not be read")}`}{f.problems.map((p) => <span key={p} className="block text-amber-900" dir="auto">{t(p)}</span>)}</p>)}
          {rep.extraction.conflicts.length > 0 && <p className="text-xs text-red-700">{t("The documents disagree")}: {rep.extraction.conflicts.join("; ")}</p>}
        </div>}
        {waiting.map((w) => <div key={w.id} className="rounded-lg border-2 border-gold p-3"><p className="text-xs font-semibold text-golddark">{t("Waiting for your confirmation")}</p><p dir="auto" className="my-1.5 whitespace-pre-wrap">{w.summary}</p><div className="flex gap-2"><button type="button" className="btn btn-sm btn-main" onClick={() => decide(w.id, "yes")}>{t("Confirm")}</button><button type="button" className="btn btn-sm" onClick={() => decide(w.id, "no")}>{t("Cancel")}</button></div></div>)}
        {busy && <p className="text-mute">{busy}</p>}
        {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-red-800">{err}</p>}
        <div ref={end} />
      </div>
      <form className="border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, v = String(new FormData(f).get("q") ?? "").trim(); if (v && !busy) { f.reset(); void ask(v); } }}>
        {state.docs && <label className="btn btn-sm mb-2 w-full">{t("New candidate from documents")}<input type="file" multiple className="sr-only" accept=".pdf,.jpg,.jpeg,.png,.mp4,.mov,.webm" disabled={!!busy} onChange={(e) => { files.current = [...(e.target.files ?? [])]; e.target.value = ""; if (files.current.length) void read(); }} /></label>}
        <div className="flex gap-2"><textarea name="q" rows={1} dir="auto" disabled={!state.on} className="input resize-none" placeholder={t("Write your question")} aria-label={t("Write your question")} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} /><button className="btn btn-main" disabled={!state.on || !!busy} aria-label={t("Send")}><Send size={16} /></button></div>
      </form>
    </section>
  );
}
