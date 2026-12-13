/** Exact money arithmetic in thousandths (TND has three decimals). No floating point anywhere. */
export const CURRENCIES = ["EUR", "ALL", "TND", "USD", "CAD"] as const;
export type Currency = (typeof CURRENCIES)[number];
const DECIMALS: Record<Currency, number> = { EUR: 2, ALL: 2, TND: 3, USD: 2, CAD: 2 };

export function milli(v: string | number | null | undefined): bigint {
  if (v === null || v === undefined || v === "") return 0n;
  const m = /^(-?)(\d+)(?:\.(\d{1,}))?$/.exec(String(v).trim());
  if (!m) throw new Error(`Not an amount: ${v}`);
  const frac = (m[3] ?? "").padEnd(3, "0");
  if (/[1-9]/.test(frac.slice(3))) throw new Error(`Too many decimals: ${v}`);
  const n = BigInt(m[2]) * 1000n + BigInt(frac.slice(0, 3));
  return m[1] ? -n : n;
}
export function fromMilli(n: bigint): string {
  const a = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${a / 1000n}.${String(a % 1000n).padStart(3, "0")}`;
}
export const add = (...v: (string | null | undefined)[]) => fromMilli(v.reduce((t, x) => t + milli(x), 0n));
export const sub = (a: string, b: string) => fromMilli(milli(a) - milli(b));
export const cmp = (a: string, b: string) => (milli(a) < milli(b) ? -1 : milli(a) > milli(b) ? 1 : 0);
export const min = (a: string, b: string) => (cmp(a, b) <= 0 ? a : b);
export const isZero = (a: string | null | undefined) => milli(a) === 0n;
export const isPos = (a: string | null | undefined) => milli(a) > 0n;

/** Reads what a person typed ("1 200,50", "1,200.50", "1200"). Returns null when it is not an amount. */
export function parseAmount(raw: unknown, currency: Currency): string | null {
  let v = String(raw ?? "").trim().replace(/[\s  ']/g, "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  if (!v) return null;
  const c = v.lastIndexOf(","), d = v.lastIndexOf(".");
  if (c >= 0 && d >= 0) v = c > d ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  else if (c >= 0) {
    // "1,200" is twelve hundred; "12,5" is twelve and a half.
    if (/^\d{1,3}(,\d{3})+$/.test(v) && currency !== "TND") v = v.replace(/,/g, "");
    else if (v.indexOf(",") === c) v = v.replace(",", ".");
    else return null;
  }
  if (!/^\d{1,10}(\.\d+)?$/.test(v)) return null;
  if ((v.split(".")[1] ?? "").replace(/0+$/, "").length > DECIMALS[currency]) return null;
  return fromMilli(milli(v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")));
}
export function fmt(amount: string | null | undefined, currency: string): string {
  const dec = DECIMALS[currency as Currency] ?? 2;
  const n = milli(amount), a = n < 0n ? -n : n;
  const whole = (a / 1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${n < 0n ? "-" : ""}${currency} ${whole}.${String(a % 1000n).padStart(3, "0").slice(0, dec)}`;
}
/** 1200.500 is shown as 1200.5 in a form field. */
export const trim = (v: string) => v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
