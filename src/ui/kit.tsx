import Link from "next/link";
import type { ReactNode } from "react";
import type { T, Locale } from "@/i18n/core";
import { PAY_STATUS, TONE, type Tone } from "@/lib/labels";
import { fmt, sub } from "@/lib/money";

const tones: Record<Tone, string> = { green: "bg-green-50 text-green-800 ring-green-200", blue: "bg-blue-50 text-blue-800 ring-blue-200", amber: "bg-amber-50 text-amber-900 ring-amber-200", red: "bg-red-50 text-red-800 ring-red-200", grey: "bg-slate-100 text-slate-700 ring-slate-200", gold: "bg-[#fbf5e8] text-golddark ring-[#e8d5a8]" };
export function Badge({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) { return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${tones[tone]}`}>{children}</span>; }
/** A status word in its colour. The word is always there: colour alone never carries the meaning. */
export function Status({ t, code, map }: { t: T; code: string; map: Record<string, string> }) { return <Badge tone={TONE[code] ?? "grey"}>{t(map[code] ?? code)}</Badge>; }
export const Pay = ({ t, code }: { t: T; code: string }) => <Status t={t} code={code} map={PAY_STATUS} />;

const names: Partial<Record<Locale, Intl.DisplayNames>> = {};
export function countryName(code: string | null | undefined, l: Locale) { if (!code) return "—"; try { return (names[l] ??= new Intl.DisplayNames([l], { type: "region" })).of(code) ?? code; } catch { return code; } }
export function langName(code: string, l: Locale) { try { return new Intl.DisplayNames([l], { type: "language" }).of(code) ?? code; } catch { return code; } }
// eslint-disable-next-line @next/next/no-img-element
export const Flag = ({ code, size = 18 }: { code: string | null | undefined; size?: number }) => (code ? <img src={`/flags/${code}.svg`} alt="" width={size} height={(size * 2) / 3} className="inline-block shrink-0 rounded-[2px] ring-1 ring-black/10" loading="lazy" /> : null);
export const Country = ({ code, l }: { code: string | null | undefined; l: Locale }) => (code ? <span className="inline-flex items-center gap-1.5"><Flag code={code} />{countryName(code, l)}</span> : <span className="text-mute">—</span>);

export function Head({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1>{title}</h1>{sub && <div className="mt-0.5 text-mute">{sub}</div>}</div>{children && <div className="no-print flex flex-wrap gap-2">{children}</div>}</div>;
}
export function Card({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{(title || right) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">{title && <h2>{title}</h2>}{right}</div>}{children}</section>;
}
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="rounded-md border border-dashed border-line px-4 py-8 text-center text-mute">{children}{action && <div className="mt-3">{action}</div>}</div>;
export const Note = ({ tone = "amber", children }: { tone?: Tone; children: ReactNode }) => <div className={`rounded-md px-3 py-2 ring-1 ring-inset ${tones[tone]}`}>{children}</div>;
export function Facts({ rows, cols = 2 }: { rows: [ReactNode, ReactNode][]; cols?: 1 | 2 | 3 }) {
  return <dl className={`grid gap-x-6 gap-y-2 ${{ 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" }[cols]}`}>{rows.map(([k, v], i) => <div key={i} className="min-w-0"><dt className="text-xs text-mute">{k}</dt><dd className="break-words">{v === null || v === undefined || v === "" ? <span className="text-mute">—</span> : v}</dd></div>)}</dl>;
}
export const Money = ({ v, c, strong }: { v: string | null | undefined; c: string; strong?: boolean }) => <span className={`num ${strong ? "font-semibold" : ""}`}>{fmt(v, c)}</span>;
/** Several currencies stand under each other; they are never added. */
export function MoneyList({ list, empty = "—" }: { list: { currency: string; amount: string }[]; empty?: ReactNode }) { const x = list.filter((m) => Number(m.amount) !== 0); return x.length ? <span className="inline-flex flex-col">{x.map((m) => <Money key={m.currency} v={m.amount} c={m.currency} />)}</span> : <span className="text-mute">{empty}</span>; }
export function Tabs({ items, now }: { items: { key: string; label: string; href: string; n?: number }[]; now: string }) {
  return <nav className="no-print mb-4 flex gap-1 overflow-x-auto border-b border-line" aria-label="Tabs">{items.map((i) => <Link key={i.key} href={i.href} aria-current={i.key === now ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 font-medium whitespace-nowrap ${i.key === now ? "border-gold text-navy" : "border-transparent text-mute hover:text-navy"}`}>{i.label}{!!i.n && <span className="ms-1.5 rounded bg-sky px-1.5 text-xs text-navy">{i.n}</span>}</Link>)}</nav>;
}
// eslint-disable-next-line @next/next/no-img-element
export const Photo = ({ doc, name, size = 36, src }: { doc?: string | null; name: string; size?: number; src?: string }) => (doc ? <img src={src ?? `/api/files/${doc}`} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover ring-1 ring-line" style={{ width: size, height: size }} loading="lazy" /> : <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-sky font-semibold text-navy" style={{ width: size, height: size, fontSize: size * 0.36 }}>{name.split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase()}</span>);
// eslint-disable-next-line @next/next/no-img-element
export const Logo = ({ doc, name, size = 44 }: { doc?: string | null; name: string; size?: number }) => (doc ? <img src={`/api/files/${doc}`} alt="" className="shrink-0 rounded bg-white object-contain p-0.5 ring-1 ring-line" style={{ width: Math.round(size * 2), height: size }} loading="lazy" /> : <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded bg-navy font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.4 }}>{name.slice(0, 1).toUpperCase()}</span>);
export const day = (d: string | Date | null | undefined, l: Locale) => (d ? new Intl.DateTimeFormat(l === "ar" ? "ar-u-nu-latn" : l === "en" ? "en-GB" : l, { dateStyle: "medium", timeZone: typeof d === "string" && d.length === 10 ? "UTC" : "Europe/Tirane" }).format(typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d) : d) : "—");
export const time = (d: string | Date | null | undefined, l: Locale) => (d ? new Intl.DateTimeFormat(l === "ar" ? "ar-u-nu-latn" : l === "en" ? "en-GB" : l, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Tirane" }).format(new Date(d)) : "—");
export function Pager({ page, pages, total, href, t }: { page: number; pages: number; total: number; href: (p: number) => string; t: T }) {
  return <div className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 text-mute"><span>{t("{n} in total", { n: total })}</span>{pages > 1 && <span className="flex items-center gap-2">{page > 1 && <Link className="btn btn-sm" href={href(page - 1)}>{t("Previous")}</Link>}<span className="num">{page} / {pages}</span>{page < pages && <Link className="btn btn-sm" href={href(page + 1)}>{t("Next")}</Link>}</span>}</div>;
}
export type SP = Record<string, string | string[] | undefined>;
export const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
export const query = (sp: SP, change: Record<string, string | number | undefined>) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, ...change })) { const x = Array.isArray(v) ? v[0] : v; if (x !== undefined && x !== "") q.set(k, String(x)); } return `?${q}`; };
type Part = { id: string; no: number; count: number; due_on: string; amount: string; paid: string; remaining: string; currency: string };
/** The parts of one amount, with what is paid, late or still to come. */
export function Plan({ list, t, l, now }: { list: Part[]; t: T; l: Locale; now: string }) {
  if (!list.length) return null;
  return <div className="mt-1"><div className="text-xs font-semibold text-mute">{t("Installments")}</div><ul className="mt-1 flex flex-wrap gap-1.5">{list.map((x) => { const done = Number(x.remaining) === 0, late = !done && x.due_on < now; return <li key={x.id} className={`rounded border px-2 py-1 text-xs ${done ? "border-green-200 bg-green-50" : late ? "border-red-200 bg-red-50" : "border-line bg-white"}`}><span className="num text-mute">{x.no}/{x.count}</span> {day(x.due_on, l)} · <Money v={x.amount} c={x.currency} /><span className={`block ${done ? "text-green-800" : late ? "font-semibold text-red-700" : "text-mute"}`}>{done ? t("Paid in full") : <>{t(late ? "Late" : "To come")}{Number(x.paid) > 0 && <> · {t("Balance")}: <Money v={x.remaining} c={x.currency} /></>}</>}</span></li>; })}</ul></div>;
}
/** How much of the agreed advance has arrived. */
export function AdvanceLine({ due, settled, c, t, out }: { due: string; settled: string; c: string; t: T; out?: boolean }) {
  if (!Number(due)) return null;
  const got = Number(settled) >= Number(due);
  return <div className={`text-xs ${got ? "text-green-800" : "text-amber-900"}`}>{t("Agreed advance")}: <Money v={due} c={c} /> · {t(got ? (out ? "Paid" : "Received") : "Not complete yet")}</div>;
}
type Sum = { currency: string; original?: string; additional?: string; agreed: string; paid: string; advance: string; installments?: string; pending: string; balance: string };
/** Payment status of one currency: never mixed with another currency. */
export const payState = (r: { paid: string; balance: string }) => (Number(r.balance) < 0 ? "Overpaid" : Number(r.balance) === 0 ? "Fully paid" : Number(r.paid) > 0 ? "Partially paid" : "Unpaid");
/** Original price, additional amounts, full amount, paid (advance and the rest), waiting and remaining, per currency. Computed by the server from the recorded amounts and payments, never typed in. */
export function MoneySummary({ rows, t, one }: { rows: Sum[]; t: T; /** One currency per row, for a narrow box. */ one?: boolean }) {
  if (!rows.length) return <p className="text-mute">{t("No agreed amount yet.")}</p>;
  return <div className={`grid gap-3 ${one ? "" : "sm:grid-cols-2 xl:grid-cols-3"}`}>{rows.map((r) => {
    const inst = r.installments ?? "0", rest = sub(sub(r.paid, r.advance), inst), st = payState(r), line = (k: string, v: string, cls = "") => <div className={`flex justify-between gap-3 ${cls}`}><span>{t(k)}</span><Money v={v} c={r.currency} /></div>;
    const original = r.original ?? r.agreed, additional = r.additional ?? "0", other = sub(sub(r.agreed, original), additional);
    return <div key={r.currency} className="rounded-md border border-line p-3" data-currency={r.currency}>
      <div className="mb-2 flex items-center justify-between"><b className="num">{r.currency}</b><span data-status={st} className={`rounded px-2 py-0.5 text-xs font-medium ${st === "Fully paid" ? "bg-green-50 text-green-800" : st === "Overpaid" ? "bg-sky text-navy" : st === "Partially paid" ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}>{t(st)}</span></div>
      {line("Original amount", original)}{line("Additional amounts", additional)}{Number(other) !== 0 && line("Corrections", other, "text-xs text-mute")}
      {line("Full updated amount", r.agreed, "font-medium border-t border-line pt-1 mt-1")}{line("Advance received", r.advance, "text-sm")}{line("Installments received", inst, "text-sm")}{line("Other payments received", Number(rest) > 0 ? rest : "0", "text-sm")}{line("Total paid", r.paid, "font-medium")}
      {Number(r.pending) > 0 && line("Waiting for confirmation", r.pending, "text-amber-900")}
      {line("Remaining balance", Number(r.balance) > 0 ? r.balance : "0", "mt-1 border-t border-line pt-1 text-base font-semibold")}
      {Number(r.balance) < 0 && <p className="text-xs text-mute">{t("Paid more than agreed")}: <Money v={sub("0", r.balance)} c={r.currency} /></p>}
    </div>;
  })}</div>;
}
/** A company with its logo and name. A link only for people who may open the company. */
export function Firm({ name, logo, href, label, size = 56 }: { name: string; logo?: string | null; href?: string | null; label?: string; size?: number }) {
  const body = <><Logo doc={logo} name={name} size={size} /><span className="min-w-0"><span className={href ? "link block font-medium" : "block font-medium"} dir="auto">{name}</span>{label && <span className="block text-xs text-mute">{label}</span>}</span></>;
  return href ? <Link href={href} className="inline-flex items-center gap-3">{body}</Link> : <span className="inline-flex items-center gap-3">{body}</span>;
}
/** A labelled progress bar, 0–100. */
export const Meter = ({ label, pct, tone = "bg-gold" }: { label?: ReactNode; pct: number; tone?: string }) => {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return <div>{label && <div className="mb-1 flex items-center justify-between gap-2 text-sm"><span className="text-mute">{label}</span><b className="num">{p}%</b></div>}<div className="h-2 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><div className={`h-2 rounded-full ${tone}`} style={{ width: `${p}%` }} /></div></div>;
};
/** Details as boxes, like a form you can read. Empty values say so plainly. */
export const Tiles = ({ rows, empty, cols = 3 }: { rows: [ReactNode, ReactNode][]; empty: string; cols?: 2 | 3 }) => <dl className={`grid gap-3 ${cols === 3 ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2"}`}>{rows.map(([a, b], i) => <div key={i} className="min-w-0 rounded-lg border border-line bg-white px-3 py-2.5"><dt className="text-xs text-mute">{a}</dt><dd className={`mt-0.5 break-words ${b === null || b === undefined || b === "" || b === false ? "text-mute" : "font-medium"}`} dir="auto">{b === null || b === undefined || b === "" || b === false ? empty : b}</dd></div>)}</dl>;
