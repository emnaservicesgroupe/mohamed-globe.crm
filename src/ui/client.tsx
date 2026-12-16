"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { translate, type Dict, type Locale, type T } from "@/i18n/core";
import type { Result } from "@/app/form";

const Ctx = createContext<{ d: Dict; l: Locale }>({ d: {}, l: "en" });
export function I18n({ d, l, children }: { d: Dict; l: Locale; children: ReactNode }) { return <Ctx.Provider value={{ d, l }}>{children}</Ctx.Provider>; }
export const useT = (): T => { const { d } = useContext(Ctx); return (k, v) => translate(d, k, v); };
export const useLocale = () => useContext(Ctx).l;
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Sends a form to the server. What was typed stays when something is wrong; a second press cannot repeat the action. */
export function ActionForm({ action, children, className, ask, onDone, label }: { action: (fd: FormData) => Promise<Result>; children: ReactNode; className?: string; ask?: string; onDone?: () => void; label?: string }) {
  const [busy, start] = useTransition(), [msg, setMsg] = useState<Result>(null), router = useRouter(), key = useRef(""), t = useT();
  return (
    <form className={className} aria-label={label} onSubmit={(e) => {
      e.preventDefault();
      if (busy || (ask && !window.confirm(ask))) return;
      const form = e.currentTarget, fd = new FormData(form, (e.nativeEvent as SubmitEvent).submitter);
      key.current ||= newKey(); fd.set("idempotencyKey", key.current);
      setMsg(null);
      start(async () => {
        const r = await action(fd).catch((x) => { if ((x as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw x; return { error: t("The server cannot be reached. Nothing was saved") } as Result; });
        setMsg(r);
        if (r?.error) return;
        key.current = ""; form.reset(); onDone?.();
        if (r?.go) router.push(r.go); router.refresh();
      });
    }}>
      <fieldset disabled={busy} className="contents">{children}</fieldset>
      {msg?.error && <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-800 ring-1 ring-red-200">{msg.error}</p>}
      {msg?.ok && <p role="status" className="mt-2 rounded-md bg-green-50 px-3 py-2 text-green-800 ring-1 ring-green-200">{msg.ok}</p>}
    </form>
  );
}
/** One button that does one thing. */
export function Act({ action, data, children, className = "btn btn-sm", ask, reason }: { action: (fd: FormData) => Promise<Result>; data?: Record<string, string>; children: ReactNode; className?: string; ask?: string; reason?: string }) {
  const [busy, start] = useTransition(), [open, setOpen] = useState(false), [err, setErr] = useState(""), router = useRouter(), t = useT(), key = useRef("");
  const go = (note?: string) => {
    if (busy || (ask && !window.confirm(ask))) return;
    const fd = new FormData(); for (const [k, v] of Object.entries(data ?? {})) fd.set(k, v); if (note !== undefined) fd.set("reason", note); key.current ||= newKey(); fd.set("idempotencyKey", key.current); setErr("");
    start(async () => { const r = await action(fd).catch((x) => { if ((x as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw x; return { error: t("The server cannot be reached. Nothing was saved") } as Result; }); if (r?.error) { setErr(r.error); return; } key.current = ""; setOpen(false); if (r?.go) router.push(r.go); router.refresh(); });
  };
  return (
    <span className="relative inline-flex flex-col">
      <button type="button" className={className} disabled={busy} onClick={() => (reason ? setOpen(true) : go())}>{children}</button>
      {open && <Modal title={reason!} onClose={() => setOpen(false)}><form onSubmit={(e) => { e.preventDefault(); go(String(new FormData(e.currentTarget).get("note") ?? "")); }}><label className="label" htmlFor="act-note">{t("Reason")}</label><textarea id="act-note" name="note" required rows={3} className="input" autoFocus />{err && <p role="alert" className="mt-2 text-red-700">{err}</p>}<div className="mt-3 flex justify-end gap-2"><button type="button" className="btn" onClick={() => setOpen(false)}>{t("Cancel")}</button><button className="btn btn-main" disabled={busy}>{t("Confirm")}</button></div></form></Modal>}
      {err && !open && <span role="alert" className="mt-1 max-w-64 text-xs text-red-700">{err}</span>}
    </span>
  );
}
export function Modal({ title, children, onClose, wide }: { title: ReactNode; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), t = useT();
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onCancel={onClose} className={`m-auto max-h-[90vh] w-[94vw] overflow-auto rounded-lg border border-line bg-white p-0 text-ink backdrop:bg-navy/50 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3"><h2 id={id}>{title}</h2><button type="button" onClick={onClose} className="btn btn-sm" aria-label={t("Close")}>✕</button></div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}
/** A button that opens a form in a window. */
export function Pop({ label, title, children, className = "btn", wide }: { label: ReactNode; title: ReactNode; children: ReactNode; className?: string; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>{open && <Modal title={title} onClose={() => setOpen(false)} wide={wide}>{children}</Modal>}</>;
}
export type Opt = { v: string; l: string };
type FProps = { name: string; label: string; value?: string | number | null; type?: string; required?: boolean; hint?: string; options?: Opt[]; empty?: string; rows?: number; placeholder?: string; wide?: boolean; max?: string; min?: string; autoComplete?: string; inputMode?: "decimal" | "numeric" | "tel" | "email"; disabled?: boolean; onChange?: (v: string) => void };
/** One labelled field of any simple kind. */
export function F({ name, label, value, type = "text", required, hint, options, empty, rows, wide, onChange, ...rest }: FProps) {
  const id = useId(), t = useT(), common = { id, name, required, className: "input", "aria-describedby": hint ? `${id}-h` : undefined, disabled: rest.disabled };
  return (
    <div className={wide ? "col-span-full" : undefined}>
      <label className="label" htmlFor={id}>{label}{required && <span className="text-red-700"> *</span>}</label>
      {options ? <select {...common} defaultValue={value ?? ""} onChange={(e) => onChange?.(e.target.value)}>{(!required || !value) && <option value="">{empty ?? t("Choose…")}</option>}{options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
        : rows ? <textarea {...common} {...{ placeholder: rest.placeholder }} rows={rows} defaultValue={value ?? ""} dir="auto" />
          : <input {...common} {...rest} type={type} defaultValue={value ?? ""} dir={["tel", "email", "date", "datetime-local", "month", "number"].includes(type) || rest.inputMode ? "ltr" : "auto"} onChange={(e) => onChange?.(e.target.value)} />}
      {hint && <p id={`${id}-h`} className="hint">{hint}</p>}
    </div>
  );
}
export function Check({ name, label, on, hint, onChange }: { name: string; label: ReactNode; on?: boolean; hint?: string; onChange?: (v: boolean) => void }) { return <label className="flex min-h-8 items-start gap-2 py-1"><input type="checkbox" name={name} defaultChecked={on} value="1" onChange={(e) => onChange?.(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-navy" /><span>{label}{hint && <span className="hint block">{hint}</span>}</span></label>; }
export const Save = ({ children, className = "btn btn-main" }: { children?: ReactNode; className?: string }) => { const t = useT(); return <button className={className}>{children ?? t("Save")}</button>; };
export const Print = () => { const t = useT(); return <button type="button" className="btn" onClick={() => window.print()}>{t("Print")}</button>; };
export function Copy({ text, label }: { text: string; label: string }) { const [ok, set] = useState(false), t = useT(); return <button type="button" className="btn btn-sm" onClick={async () => { await navigator.clipboard.writeText(text).catch(() => window.prompt(label, text)); set(true); setTimeout(() => set(false), 2000); }}>{ok ? t("Copied") : label}</button>; }
/** Changes the page's filters without a button. */
export function Filter({ name, label, value, options }: { name: string; label: string; value?: string; options: Opt[] }) {
  const router = useRouter(), id = useId();
  return <div className="min-w-32 flex-1"><label className="label" htmlFor={id}>{label}</label><select id={id} className="input" value={value ?? ""} onChange={(e) => { const q = new URLSearchParams(window.location.search); if (e.target.value) q.set(name, e.target.value); else q.delete(name); q.delete("page"); router.push(`?${q}`); }}><option value="">—</option>{options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select></div>;
}
export function Upload({ url = "/api/upload", data, accept, label, multiple, categories, small }: { url?: string; data: Record<string, string>; accept?: string; label: string; multiple?: boolean; categories?: Opt[]; small?: boolean }) {
  const [busy, setBusy] = useState(false), [pct, setPct] = useState(0), [err, setErr] = useState<string[]>([]), [cat, setCat] = useState(categories?.[0]?.v ?? ""), router = useRouter(), t = useT(), id = useId();
  const send = (f: File) => new Promise<string | null>((ok) => {
    const fd = new FormData(); for (const [k, v] of Object.entries(data)) fd.set(k, v); if (categories) fd.set("category", cat); fd.set("file", f);
    const x = new XMLHttpRequest(); x.open("POST", url); x.upload.onprogress = (e) => setPct(Math.round((e.loaded / e.total) * 100));
    x.onload = () => { try { ok(JSON.parse(x.responseText).error ?? null); } catch { ok(t("The server cannot be reached. Nothing was saved")); } }; x.onerror = () => ok(t("The server cannot be reached. Nothing was saved")); x.send(fd);
  });
  return (
    <div className="flex flex-wrap items-end gap-2">
      {categories && <div><label className="label" htmlFor={`${id}c`}>{t("Type of file")}</label><select id={`${id}c`} className="input" value={cat} onChange={(e) => setCat(e.target.value)}>{categories.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}</select></div>}
      <label className={`btn ${small ? "btn-sm" : ""} cursor-pointer ${busy ? "opacity-60" : ""}`}>{busy ? `${pct}%` : label}<input type="file" className="sr-only" accept={accept} multiple={multiple} disabled={busy} onChange={async (e) => { const files = [...(e.target.files ?? [])], bad: string[] = []; e.target.value = ""; setBusy(true); setErr([]); for (const f of files) { const x = await send(f); if (x) bad.push(`${f.name}: ${x}`); } setErr(bad); setBusy(false); router.refresh(); }} /></label>
      {err.map((x) => <p key={x} role="alert" className="w-full text-red-700">{x}</p>)}
    </div>
  );
}
