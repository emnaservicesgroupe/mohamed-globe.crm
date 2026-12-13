/** Reads the two machine lines at the bottom of a passport (ICAO 9303, TD3) and proves them with their check digits. */
const value = (c: string) => (c === "<" ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55);
export const checkDigit = (v: string) => [...v].reduce((t, c, i) => t + value(c) * [7, 3, 1][i % 3], 0) % 10;
export type Mrz = { lastName: string; firstNames: string[]; passportNo: string; issuingCountry: string; nationality: string; dateOfBirth: string; gender: "MALE" | "FEMALE" | null; expiresOn: string; valid: boolean; failed: string[] };

/** A two-digit year: a birth year is in the past, an expiry year is near today. */
function date(v: string, kind: "birth" | "expiry", now = new Date()) {
  if (!/^\d{6}$/.test(v)) return "";
  const yy = Number(v.slice(0, 2)), cur = now.getFullYear() % 100, century = Math.floor(now.getFullYear() / 100) * 100;
  const year = kind === "birth" ? (yy > cur ? century - 100 + yy : century + yy) : yy > cur + 50 ? century - 100 + yy : century + yy;
  const iso = `${year}-${v.slice(2, 4)}-${v.slice(4, 6)}`, d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? "" : iso;
}
export function parseMrz(lines: string[]): Mrz | null {
  const l = lines.map((x) => x.toUpperCase().replace(/\s/g, "").replace(/«/g, "<<")).filter((x) => /^[A-Z0-9<]{42,46}$/.test(x)).map((x) => x.padEnd(44, "<").slice(0, 44));
  const a = l.find((x) => x[0] === "P"), b = l.find((x) => x !== a);
  if (!a || !b) return null;
  const [last, ...rest] = a.slice(5).split("<<"), failed: string[] = [];
  const test = (name: string, v: string, d: string) => { if (String(checkDigit(v)) !== (d === "<" ? "0" : d)) failed.push(name); };
  test("passport number", b.slice(0, 9), b[9]); test("date of birth", b.slice(13, 19), b[19]); test("expiry date", b.slice(21, 27), b[27]);
  test("whole line", b.slice(0, 10) + b.slice(13, 20) + b.slice(21, 43), b[43]);
  return {
    lastName: last.replace(/</g, " ").trim(), firstNames: rest.join("<").split("<").filter(Boolean), passportNo: b.slice(0, 9).replace(/</g, ""), issuingCountry: a.slice(2, 5).replace(/</g, ""), nationality: b.slice(10, 13).replace(/</g, ""),
    dateOfBirth: date(b.slice(13, 19), "birth"), gender: b[20] === "M" ? "MALE" : b[20] === "F" ? "FEMALE" : null, expiresOn: date(b.slice(21, 27), "expiry"), valid: !failed.length, failed,
  };
}
/** Three-letter passport codes of the countries we meet most; others are left for a person to choose. */
const ISO3: Record<string, string> = Object.fromEntries("TUN:TN ALB:AL ITA:IT D:DE DEU:DE CAN:CA FRA:FR ESP:ES PRT:PT GRC:GR MAR:MA DZA:DZ EGY:EG LBY:LY TUR:TR IND:IN PAK:PK BGD:BD NPL:NP LKA:LK PHL:PH IDN:ID VNM:VN KEN:KE NGA:NG GHA:GH SEN:SN CMR:CM CIV:CI ETH:ET SDN:SD SYR:SY LBN:LB JOR:JO IRQ:IQ YEM:YE SAU:SA ARE:AE QAT:QA GBR:GB USA:US ROU:RO HRV:HR POL:PL MLT:MT SRB:RS MKD:MK MNE:ME RKS:XK BIH:BA UKR:UA GEO:GE ARM:AM AZE:AZ UZB:UZ KAZ:KZ KGZ:KG TJK:TJ MLI:ML GIN:GN BEN:BJ TGO:TG BFA:BF NER:NE MRT:MR UGA:UG TZA:TZ RWA:RW GMB:GM CHN:CN THA:TH MMR:MM COL:CO PER:PE BRA:BR".split(" ").map((x) => x.split(":")));
export const iso2 = (c: string) => ISO3[c.toUpperCase()] ?? null;
