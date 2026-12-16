"use client";
// Change an application's stage straight from the candidate list. Same server rule as inside the candidate:
// permission, history, and a written reason to go back, hold, reject or cancel.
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

export function StageSelect({ id, now, resume, stages, label }: { id: string; now: string; resume?: string | null; stages: StageOpt[]; label: string }) {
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
  const main = stages.filter((s) => s.kind === "MAIN"), side = stages.filter((s) => s.kind !== "MAIN");
  return (
    <span className="inline-flex flex-col gap-1">
      <select aria-label={`${t("Stage")} · ${label}`} disabled={busy} value={pick || now} onChange={(e) => choose(e.target.value)}
        className={`max-w-48 cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${TONE[stageTone(pick || now)] ?? TONE.blue} ${busy ? "opacity-60" : ""}`}>
        <optgroup label={t("Main steps")}>{main.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</optgroup>
        {side.length > 0 && <optgroup label={t("Other")}>{side.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</optgroup>}
      </select>
      {pick && <span className="flex flex-wrap items-center gap-1">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Note or reason")} aria-label={t("Note or reason")} className="min-w-32 flex-1 rounded border border-line px-2 py-1 text-xs" autoFocus />
        <button type="button" className="btn btn-sm btn-main" disabled={busy || !note.trim()} onClick={() => send(pick, note.trim())}>{t("Move")}</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setPick(""); setNote(""); setErr(""); }}>{t("Cancel")}</button>
      </span>}
      {err && <span role="alert" className="max-w-56 text-xs text-red-800">{err}</span>}
    </span>
  );
}
