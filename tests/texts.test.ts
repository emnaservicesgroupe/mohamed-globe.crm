import { expect, it } from "vitest";
import { dictFor, translate } from "@/i18n/core";
import { LINES } from "@/i18n/dict";
import { collect } from "../scripts/texts";

/** Names, examples, letters and technical words that are not screen texts. The I-Form PDF answers are English on purpose, like the official form. */
const NOT_A_TEXT = /^(No visas$|Not needed \(no visas\)$|No children$|Photo\n47 mm|Attached$|Birthdate$|Europe\/Tirane|Globe Bridge|Hello,|Please review the candidates we|Private candidate link|Your code for|This is a test e-mail|Test mode$|Happy New|Dear \{|Bonne ann|Bonjour|Cash box (EUR|ALL|TND)|Bank (EUR|ALL|USD|CAD)|English|Français|Shqip|Tirana, Alb|Divided between|Stop receiving these|Ne plus|Mos merr|List-Unsub|Enter$|Tabs$)/;
const marks = (v: string) => [...v.matchAll(/\{+\w+\}+/g)].map((m) => m[0]).sort().join();

it("every text on every screen exists in Arabic, French and Albanian", () => {
  const { sure, maybe } = collect(), need = [...sure.keys(), ...[...maybe.keys()].filter((x) => !NOT_A_TEXT.test(x)).flatMap((x) => x.split("|"))];
  expect(need.length).toBeGreaterThan(1000);
  for (const l of ["ar", "fr", "sq"] as const) { const d = dictFor(l); expect(need.filter((k) => !d[k]), l).toEqual([]); }
});
it("every translation keeps its blanks, and Arabic is really Arabic", () => {
  const bad: string[] = [];
  for (const line of LINES.split("\n").filter(Boolean)) {
    const p = line.split("|"); if (p.length !== 4 || p.some((x) => !x.trim())) { bad.push(line); continue; }
    if (p.slice(1).some((x) => marks(x) !== marks(p[0])) || /[٠-٩]/.test(p[1])) bad.push(line);
    if (!/[؀-ۿ]/.test(p[1]) && /[a-z]{4}/.test(p[0].replace(/\{\w+\}|smtp|claude/gi, ""))) bad.push(line);
  }
  expect(bad).toEqual([]); expect(translate(dictFor("ar"), "{n} in total", { n: 5 })).toContain("5");
});
