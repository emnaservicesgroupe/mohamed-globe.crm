"use client";
import Link from "next/link";
import { useState } from "react";
import { stageTone } from "@/lib/stage";
import { useLocale, useT } from "./client";
import { Badge, countryName, Flag, Money, Photo } from "./kit";

type Row = { id: string; ref: string; name: string; photo: string | null; nationality: string | null; profession: string | null; years: number | null; phone: string | null; source: string | null; staff: string | null; consent: boolean; test: boolean; apps: { id: string; destination: string; stage: string; code: string; employer: string | null }[]; money: { currency: string; balance: string; settled: string }[] };
export function CandidateList({ rows, cards, share, exportUrl }: { rows: Row[]; cards: boolean; share: boolean; exportUrl: string | null }) {
  const t = useT(), l = useLocale(), [sel, setSel] = useState<Set<string>>(new Set()), all = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const flip = (id: string) => setSel((x) => { const n = new Set(x); if (!n.delete(id)) n.add(id); return n; });
  const box = (r: Row) => <input type="checkbox" className="size-4 accent-navy" checked={sel.has(r.id)} onChange={() => flip(r.id)} aria-label={`${t("Choose")} ${r.name}`} />;
  const app = (r: Row) => (r.apps.length ? <span className="flex flex-col gap-1">{r.apps.slice(0, 3).map((a) => <span key={a.id} className="inline-flex items-center gap-1.5"><Flag code={a.destination} /><span className="sr-only">{countryName(a.destination, l)}</span><Badge tone={stageTone(a.code)}>{a.stage}</Badge></span>)}{r.apps.length > 3 && <span className="text-xs text-mute">+{r.apps.length - 3}</span>}</span> : <span className="text-mute">—</span>);
  const bal = (r: Row) => (r.money.length ? <span className="flex flex-col">{r.money.map((m) => <span key={m.currency} className={Number(m.balance) > 0 ? "text-red-800" : "text-green-800"}><Money v={m.balance} c={m.currency} /></span>)}</span> : <span className="text-mute">—</span>);
  const who = (r: Row) => <span className="flex items-center gap-2.5"><Photo doc={r.photo} name={r.name} /><span className="min-w-0"><Link href={`/candidates/${r.id}`} className="link block">{r.name}</Link><span className="text-xs text-mute">{r.ref}{r.test && ` · ${t("TEST")}`}</span></span></span>;
  return (
    <>
      {(share || exportUrl) && sel.size > 0 && <div className="sticky top-14 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-navy px-3 py-2 text-white"><span>{t("{n} chosen", { n: sel.size })}</span>{share && <Link className="btn btn-sm btn-gold" href={`/sharing/new?ids=${[...sel].join(",")}`}>{t("Share with an employer")}</Link>}{exportUrl && <a className="btn btn-sm" href={`${exportUrl}?ids=${[...sel].join(",")}`}>Excel</a>}<button type="button" className="btn btn-sm" onClick={() => setSel(new Set())}>{t("Clear")}</button></div>}
      {cards ? <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rows.map((r) => <li key={r.id} className="card"><div className="flex items-start justify-between gap-2">{who(r)}{box(r)}</div><dl className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><dt className="text-mute">{t("Nationality")}</dt><dd className="flex items-center gap-1.5"><Flag code={r.nationality} />{countryName(r.nationality, l)}</dd></div><div><dt className="text-mute">{t("Profession")}</dt><dd>{r.profession ?? "—"}</dd></div><div><dt className="text-mute">{t("Destination")}</dt><dd>{app(r)}</dd></div><div><dt className="text-mute">{t("Balance")}</dt><dd>{bal(r)}</dd></div></dl></li>)}</ul>
        : <div className="scroll-x rounded-lg border border-line bg-white"><table className="tbl"><thead><tr><th className="w-8"><input type="checkbox" className="size-4 accent-navy" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => r.id)))} aria-label={t("Choose all on this page")} /></th><th>{t("Candidate")}</th><th>{t("Nationality")}</th><th>{t("Profession")}</th><th>{t("Destination and stage")}</th><th>{t("Phone")}</th><th>{t("Source")}</th><th>{t("Responsible")}</th><th className="!text-end">{t("Balance")}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{box(r)}</td><td>{who(r)}</td><td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Flag code={r.nationality} />{countryName(r.nationality, l)}</span></td><td>{r.profession ?? "—"}{r.years !== null && <span className="block text-xs text-mute">{t("{n} years", { n: r.years })}</span>}</td><td>{app(r)}</td><td><span className="num">{r.phone ?? "—"}</span></td><td>{r.source}</td><td>{r.staff ?? "—"}</td><td className="text-end">{bal(r)}</td></tr>)}</tbody></table></div>}
    </>
  );
}
