"use client";
import { useState } from "react";
import { useT } from "./client";

/** The reference number with a button that copies it. */
export function CopyRef({ v }: { v: string }) {
  const t = useT(), [done, setDone] = useState(false);
  return <span className="inline-flex items-center gap-1.5"><span className="num text-mute">{v}</span><button type="button" className="rounded px-1.5 py-0.5 text-xs text-mute ring-1 ring-line hover:text-navy hover:ring-gold" onClick={() => { void navigator.clipboard?.writeText(v); setDone(true); setTimeout(() => setDone(false), 1500); }} aria-label={t("Copy the reference")}>{done ? t("Copied") : t("Copy")}</button></span>;
}
export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="btn" onClick={() => window.print()}>{label}</button>;
}
