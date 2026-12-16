import { getT } from "@/i18n/server";
import { requireUser } from "@/server/auth";
import { AppError, toAppError, type Ctx } from "@/server/core";
import { parseAmount, type Currency } from "@/lib/money";

export type Result = { ok?: string; error?: string; go?: string } | null;
/** Reads a form by kind, so that an empty box is empty and a wrong amount is an error, never zero. */
export class Form {
  constructor(public fd: FormData) {}
  s(k: string) { const v = this.fd.get(k); return typeof v === "string" ? v.trim() : ""; }
  n(k: string) { return this.s(k) || null; }
  b(k: string) { return this.fd.get(k) === "1"; }
  list(k: string) { return this.fd.getAll(k).filter((x): x is string => typeof x === "string" && !!x); }
  /** Every value in order, empty ones too, for rows that belong together. */
  all(k: string) { return this.fd.getAll(k).map((x) => (typeof x === "string" ? x.trim() : "")); }
  csv(k: string) { return this.s(k).split(/[,،;\n]/).map((x) => x.trim()).filter(Boolean); }
  cur(k = "currency") { return this.s(k) as Currency; }
  amount(k: string, cur: Currency, optional?: false): string;
  amount(k: string, cur: Currency, optional: true): string | null;
  amount(k: string, cur: Currency, optional = false): string | null {
    const raw = this.s(k);
    if (!raw && optional) return null;
    if (!["EUR", "ALL", "TND", "USD", "CAD"].includes(cur)) throw new AppError("Choose the currency");
    const v = parseAmount(raw, cur);
    if (v === null) throw new AppError("This is not a valid amount");
    return v;
  }
  /** A date and time box, written in Tirana time. */
  when(k: string): Date | null {
    const v = this.s(k);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
    const utc = new Date(`${v.slice(0, 16)}:00Z`), shown = new Date(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Tirane", dateStyle: "short", timeStyle: "medium" }).format(utc).replace(" ", "T") + "Z");
    return new Date(utc.getTime() - (shown.getTime() - utc.getTime()));
  }
  pick(...k: string[]) { return Object.fromEntries(k.map((x) => [x, this.n(x)])); }
}
type Out = { ok?: string; go?: string; vars?: Record<string, string> } | void;
export async function finish(run: () => Promise<Out>): Promise<Result> {
  const t = await getT();
  try { const r = await run(); return { ok: r?.ok ? t(r.ok, r.vars) : r?.go ? undefined : t("Saved"), go: r?.go }; }
  catch (e) { if ((e as { digest?: string })?.digest) throw e; const x = toAppError(e); return { error: t(x.code, x.vars) }; }
}
/** Every button of a signed-in person: who they are is read again from the database each time; the service checks the permission. */
export const signed = (fn: (c: Ctx, f: Form) => Promise<Out>, beforePassword = false) => async (fd: FormData): Promise<Result> => { const c = await requireUser(); if (c.user.mustChangePassword && !beforePassword) return { go: "/change-password" }; return finish(() => fn(c, new Form(fd))); };
export const open = (fn: (f: Form) => Promise<Out>) => async (fd: FormData): Promise<Result> => finish(() => fn(new Form(fd)));
