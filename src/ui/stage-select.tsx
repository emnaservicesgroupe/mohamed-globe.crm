"use client";
// Change an application's stage from the candidate list (menu) or the candidate page (numbered steps).
// Same server rule as everywhere: permission, history, and a written reason to go back, hold, reject or cancel.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { stageAction } from "@/app/actions";
import { stageTone } from "@/lib/stage";
import { useT } from "./client";

export type StageOpt = { v: string; l: string; kind: string; sort: number };
const NEEDS_REASON = ["REJECTED", "CANCELLED", "ON_HOLD", "MISSING_INFO"];
const TONE: Record<string, string> = {
  green: "bg-green-50 text-green-800 ring-green-300",
  red: "bg-red-50 text-red-800 ring-red-300",
  amber: "bg-amber-50 text-amber-900 ring-amber-300",
  grey: "bg-gray-50 text-gray-700 ring-gray-300",
  blue: "bg-sky text-navy ring-blue-200",
};

/** The moving part both views share: decide if a reason is needed, send, show the error. */
function useStageMove(id: string, now: string, resume: string | null | undefined, stages: StageOpt[]) {
  const t = useT(), router = useRouter(), [busy, start] = useTransition(), [pick, setPick] = useState(""), [note, setNote] = useState(""), [err, setErr] = useState("");
  const by = new Map(stages.map((s) => [s.v, s]));
  const needsReason = (to: string) => {
    const target = by.get(to), from = by.get(now);
    if (!target || !from) return false;
    const fromSort = from.kind === "MAIN" ? from.sort : (by.get(resume ?? "NEW")?.sort ?? 0);
    return NEEDS_REASON.includes(to) || ["REJECTED", "CANCELLED", "COMPLETED"].includes(now) || (target.kind === "MAIN" && target.sort < fromSort);
  };
  const send = (to: string, reason: string) => start(async () => {
    const fd = new FormData();
    fd.set("id", id); fd.set("to", to); fd.set("seen", now); fd.set("reason", reason);
    const r = await stageAction(fd).catch(() => ({ error: t("The server cannot be reached. Nothing was saved") }));
    if (r?.error) { setErr(r.error); setPick(to); return; }
    setPick(""); setNote(""); setErr(""); router.refresh();
  });
  const choose = (to: string) => { setErr(""); if (to === now) { setPick(""); return; } if (needsReason(to)) setPick(to); else send(to, ""); };
  const cancel = () => { setPick(""); setNote(""); setErr(""); };
  const box = pick ? <span className="flex flex-wrap items-center gap-1">
    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Note or reason")} aria-label={t("Note or reason")} className="min-w-32 flex-1 rounded border border-line px-2 py-1 text-xs" autoFocus />
    <button type="button" className="btn btn-sm btn-main" disabled={busy || !note.trim()} onClick={() => send(pick, note.trim())}>{t("Move")}</button>
    <button type="button" className="btn btn-sm" disabled={busy} onClick={cancel}>{t("Cancel")}</button>
  </span> : null;
  return { t, busy, pick, choose, box, err: err ? <span role="alert" className="max-w-xl text-xs text-red-800">{err}</span> : null };
}

export function StageSelect({ id, now, resume, stages, label }: { id: string; now: string; resume?: string | null; stages: StageOpt[]; label: string }) {
  const m = useStageMove(id, now, resume, stages), t = m.t;
  const main = stages.filter((s) => s.kind === "MAIN"), side = stages.filter((s) => s.kind !== "MAIN");
  return (
    <span className="inline-flex flex-col gap-1">
      <select aria-label={`${t("Stage")} · ${label}`} disabled={m.busy} value={m.pick || now} onChange={(e) => m.choose(e.target.value)}
        className={`max-w-48 cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${TONE[stageTone(m.pick || now)] ?? TONE.blue} ${m.busy ? "opacity-60" : ""}`}>
        <optgroup label={t("Main steps")}>{main.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</optgroup>
        {side.length > 0 && <optgroup label={t("Other")}>{side.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</optgroup>}
      </select>
      {m.box}{m.err}
    </span>
  );
}

/** All main steps as numbered boxes: done, now, still to come. A click moves the application there. */
export function StageSteps({ id, now, resume, stages, move, label }: { id: string; now: string; resume?: string | null; stages: StageOpt[]; move: boolean; label: string }) {
  const m = useStageMove(id, now, resume, stages), t = m.t;
  const main = stages.filter((s) => s.kind === "MAIN").sort((a, b) => a.sort - b.sort), side = stages.filter((s) => s.kind !== "MAIN");
  const cur = stages.find((s) => s.v === now), at = cur?.kind === "MAIN" ? cur.sort : (stages.find((s) => s.v === (resume ?? "NEW"))?.sort ?? 0);
  const look = (s: StageOpt) => s.v === now || s.v === m.pick ? "border-gold bg-gold/10 font-semibold text-navy ring-2 ring-gold/40" : s.sort < at ? "border-green-200 bg-green-50 text-green-900" : "border-line bg-white text-ink/80";
  return (
    <div className="space-y-3">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4" aria-label={`${t("Stage")} · ${label}`}>
        {main.map((s, i) => <li key={s.v}>
          <button type="button" disabled={!move || m.busy || s.v === now} onClick={() => m.choose(s.v)} title={s.l} aria-current={s.v === now ? "step" : undefined}
            className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-start text-sm transition ${look(s)} ${move && s.v !== now ? "cursor-pointer hover:border-gold" : "cursor-default"}`}>
            <span className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs ${s.v === now ? "bg-gold text-white" : s.sort < at ? "bg-green-600 text-white" : "bg-gray-100 text-mute"}`}>{s.sort < at && s.v !== now ? "✓" : i + 1}</span>
            <span className="truncate">{s.l}</span>
          </button>
        </li>)}
      </ol>
      {side.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs text-mute">{t("Other")}:</span>
        {side.map((s) => <button key={s.v} type="button" disabled={!move || m.busy || s.v === now} onClick={() => m.choose(s.v)}
          className={`rounded-full px-2.5 py-1 text-xs ring-1 ${s.v === now || s.v === m.pick ? TONE[stageTone(s.v)] + " font-semibold" : "bg-white text-ink/80 ring-line"} ${move && s.v !== now ? "cursor-pointer hover:ring-gold" : "cursor-default"}`}>{s.l}</button>)}
      </div>}
      {m.box}{m.err}
    </div>
  );
}
