import { cache } from "react";
import { cookies } from "next/headers";
import { currentCtx } from "@/server/auth";
import { dictFor, translate, type Locale, type T } from "./core";

export const LOCALES: Locale[] = ["en", "ar", "fr", "sq"];
/** The person's own language; before sign-in, the language chosen on this browser. */
export const getLocale = cache(async (): Promise<Locale> => {
  const c = await currentCtx().catch(() => null);
  if (c) return c.user.locale;
  const v = (await cookies()).get("gb_lang")?.value as Locale;
  return LOCALES.includes(v) ? v : "en";
});
export async function getT(locale?: Locale): Promise<T> { const l = locale ?? (await getLocale()), d = dictFor(l); return (key, vars) => translate(d, key, vars); }
