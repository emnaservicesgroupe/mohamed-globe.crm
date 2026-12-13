import { LINES } from "./dict";

export type Locale = "en" | "ar" | "fr" | "sq";
export type Vars = Record<string, string | number | null | undefined>;
export type T = (key: string, vars?: Vars) => string;
export type Dict = Record<string, string>;
const COL = { ar: 1, fr: 2, sq: 3 } as const;
const made: Partial<Record<Locale, Dict>> = {};
/** Every line is: English | Arabic | French | Albanian. The English sentence is the key. */
export function dictFor(l: Locale): Dict {
  if (l === "en") return {};
  return (made[l] ??= Object.fromEntries(LINES.split("\n").filter(Boolean).map((x) => x.split("|")).map((p) => [p[0], p[COL[l]]])));
}
export function translate(d: Dict, key: string, vars?: Vars): string {
  const text = d[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : d[String(vars[k])] ?? String(vars[k] ?? ""))) : text;
}
