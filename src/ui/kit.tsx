import Link from "next/link";
import type { ReactNode } from "react";
import type { T, Locale } from "@/i18n/core";
import { PAY_STATUS, TONE, type Tone } from "@/lib/labels";
import { fmt } from "@/lib/money";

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
export const Logo = ({ doc, name, size = 32 }: { doc?: string | null; name: string; size?: number }) => (doc ? <img src={`/api/files/${doc}`} alt="" className="shrink-0 rounded object-contain ring-1 ring-line" style={{ width: size, height: size }} loading="lazy" /> : <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded bg-navy font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.4 }}>{name.slice(0, 1).toUpperCase()}</span>);
export const day = (d: string | Date | null | undefined, l: Locale) => (d ? new Intl.DateTimeFormat(l === "ar" ? "ar-u-nu-latn" : l === "en" ? "en-GB" : l, { dateStyle: "medium", timeZone: typeof d === "string" && d.length === 10 ? "UTC" : "Europe/Tirane" }).format(typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d) : d) : "—");
export const time = (d: string | Date | null | undefined, l: Locale) => (d ? new Intl.DateTimeFormat(l === "ar" ? "ar-u-nu-latn" : l === "en" ? "en-GB" : l, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Tirane" }).format(new Date(d)) : "—");
export function Pager({ page, pages, total, href, t }: { page: number; pages: number; total: number; href: (p: number) => string; t: T }) {
  return <div className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 text-mute"><span>{t("{n} in total", { n: total })}</span>{pages > 1 && <span className="flex items-center gap-2">{page > 1 && <Link className="btn btn-sm" href={href(page - 1)}>{t("Previous")}</Link>}<span className="num">{page} / {pages}</span>{page < pages && <Link className="btn btn-sm" href={href(page + 1)}>{t("Next")}</Link>}</span>}</div>;
}
export type SP = Record<string, string | string[] | undefined>;
export const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
export const query = (sp: SP, change: Record<string, string | number | undefined>) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ ...sp, ...change })) { const x = Array.isArray(v) ? v[0] : v; if (x !== undefined && x !== "") q.set(k, String(x)); } return `?${q}`; };
