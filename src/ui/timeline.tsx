import type { Locale, T } from "@/i18n/core";
import { Badge, time } from "./kit";
import { stageTone } from "@/lib/stage";
type St = { code: string; name: string; sort: number; kind: string; active: boolean };
/** How far the application is. The stage name and the numbers are always written next to the bar. */
export function Progress({ stages, now, resume, t }: { stages: St[]; now: string; resume?: string | null; t: T }) {
  const main = stages.filter((x) => x.kind === "MAIN" && x.active), cur = stages.find((x) => x.code === now), at = cur?.kind === "MAIN" ? now : resume ?? "NEW", i = Math.max(0, main.findIndex((x) => x.code === at)), bad = now === "REJECTED" || now === "CANCELLED", wait = cur?.kind === "SIDE" && !bad;
  return <div><div className="mb-1.5 flex flex-wrap items-center gap-2"><Badge tone={stageTone(now)}>{t(cur?.name ?? now)}</Badge>{cur?.kind === "SIDE" && resume && <span className="text-xs text-mute">{t("Was at")}: {t(stages.find((x) => x.code === resume)?.name ?? resume)}</span>}<span className="num ms-auto text-xs text-mute">{i + 1} / {main.length}</span></div>
    <ol className="flex gap-0.5" aria-label={t("Progress")}>{main.map((x, n) => <li key={x.code} title={t(x.name)} className={`h-2 flex-1 rounded-[2px] ${n < i ? "bg-green-700" : n === i ? (bad ? "bg-red-700" : wait ? "bg-amber-500" : now === "COMPLETED" ? "bg-green-700" : "bg-blue-700") : "bg-slate-200"}`}><span className="sr-only">{t(x.name)}</span></li>)}</ol></div>;
}
export function History({ rows, stages, t, l }: { rows: { id: number; fromStage: string | null; toStage: string; at: Date; byLabel: string; note: string | null }[]; stages: St[]; t: T; l: Locale }) {
  const name = (c: string) => t(stages.find((x) => x.code === c)?.name ?? c);
  return <ol className="space-y-2 border-s-2 border-line ps-3">{rows.map((h) => <li key={h.id}><div className="font-medium">{name(h.toStage)}</div><div className="text-xs text-mute">{time(h.at, l)} · {h.byLabel}{h.note && <> · <span dir="auto">{h.note}</span></>}</div></li>)}</ol>;
}
