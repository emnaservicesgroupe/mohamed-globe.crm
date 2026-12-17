import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, s } from "@/db";
import type { IFormChild, IFormVisa } from "@/db/schema";
import { AppError, audit, diff, forbidden, need, type Ctx } from "./core";
import { candidateDocuments } from "./files";
import { fullName, parse } from "./people";
import { candidateInScope } from "./scope";

/* The Albanian I-Form. Most answers already live in the candidate profile; the rest are kept in candidate_iforms. */
const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
const text = (max = 200) => opt(z.string().trim().max(max));
const day = opt(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"));
const cc = opt(z.string().regex(/^[A-Z]{2}$/));
const int = (max: number) => opt(z.coerce.number().int().min(0).max(max));
const yesNo = opt(z.enum(["1", "0"]).transform((v) => v === "1"));
export const iformInput = z.object({
  previousStays: text(1000), albaniaEntries: int(99), hadVisas: yesNo, visaRefused: yesNo, refusalNote: text(1000),
  visas: z.array(z.object({ country: cc, issuedOn: day, expiresOn: day })).max(10).default([]),
  childrenInCare: yesNo, underageChildren: int(30),
  kids: z.array(z.object({ lastName: text(100), firstName: text(100), birthDate: day, gender: opt(z.enum(["MALE", "FEMALE"])) })).max(20).default([]),
  spouseFirstName: text(100), spouseLastName: text(100), spouseBirthDate: day, spouseBirthPlace: text(200),
});
export type IForm = typeof s.candidateIForms.$inferSelect;

export async function getIForm(c: Ctx, candidateId: string) {
  await candidateInScope(c, candidateId);
  const [f] = await db.select().from(s.candidateIForms).where(eq(s.candidateIForms.candidateId, candidateId));
  return f ?? null;
}

/** Staff fill in the answers the profile does not hold. The version stops two people overwriting each other. */
export async function saveIForm(c: Ctx, candidateId: string, raw: unknown, version: number) {
  if (!c.staff) throw forbidden();
  need(c, "candidates.edit");
  const k = await candidateInScope(c, candidateId), r = parse(iformInput, raw), now = new Date().toISOString().slice(0, 10);
  const visas: IFormVisa[] = r.visas.filter((v) => v.country || v.issuedOn || v.expiresOn);
  const kids: IFormChild[] = r.kids.filter((v) => v.lastName || v.firstName || v.birthDate || v.gender);
  if (visas.some((v) => v.issuedOn && v.expiresOn && v.expiresOn < v.issuedOn)) throw new AppError("A visa expiry date is before its issue date");
  if (visas.some((v) => v.issuedOn && v.issuedOn > now)) throw new AppError("A visa issue date is in the future");
  if (kids.some((v) => v.birthDate && v.birthDate > now) || (r.spouseBirthDate && r.spouseBirthDate > now)) throw new AppError("A date of birth is in the future");
  if (r.underageChildren !== null && r.childrenInCare === false && r.underageChildren > 0) throw new AppError("You answered “No children in care” but gave a number of children");
  const i = { ...r, visas, kids };
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(s.candidateIForms).where(eq(s.candidateIForms.candidateId, candidateId)).for("update");
    if ((before?.version ?? 0) !== version) throw new AppError("Someone else changed this form. Reload the page and try again", 409);
    const set = { ...i, version: version + 1, updatedBy: c.user.id, updatedAt: new Date() };
    const [row] = before
      ? await tx.update(s.candidateIForms).set(set).where(eq(s.candidateIForms.candidateId, candidateId)).returning()
      : await tx.insert(s.candidateIForms).values({ candidateId, ...set }).onConflictDoNothing().returning();
    if (!row) throw new AppError("Someone else changed this form. Reload the page and try again", 409);
    const d = diff((before ?? {}) as Record<string, unknown>, i as unknown as Record<string, unknown>);
    if (d.changed.length) await audit(tx, c, { action: "IFORM_CHANGED", entity: "candidate", entityId: candidateId, summary: `${k.ref}: ${d.changed.join(", ")}`, before: d.before, after: d.after });
    return row;
  });
}

type Doc = typeof s.documents.$inferSelect;
export type IFormRow = { q: string; a: string | null; file?: boolean; table?: (string | null)[][] };
export type IFormItem = { no: string; rows: IFormRow[] };

const dmy = (v: string | Date | null | undefined) => { if (!v) return null; const d = typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10); const [y, m, x] = d.split("-"); return `${x}.${m}.${y}`; };
const land = (code: string | null | undefined) => { if (!code) return null; try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; } };
const yes = (b: boolean | null | undefined) => (b === null || b === undefined ? null : b ? "Yes" : "No");
const filed = (d: Doc | null | undefined) => (d ? `Attached: ${d.fileName} (${dmy(d.createdAt)})` : null);
const MARITAL: Record<string, string> = { SINGLE: "single", DIVORCED: "divorced", WIDOWED: "widowed" };

/** Everything the form needs, read once: the profile, the extra answers and the newest usable file of each kind. */
export async function iformSheet(c: Ctx, candidateId: string) {
  const k = await candidateInScope(c, candidateId);
  const [[f], docs] = await Promise.all([db.select().from(s.candidateIForms).where(eq(s.candidateIForms.candidateId, candidateId)), candidateDocuments(candidateId)]);
  const usable = docs.filter((d) => d.status !== "REJECTED"), latest = (cat: string) => usable.find((d) => d.category === cat) ?? null;
  const photo = latest("PASSPORT_PHOTO") ?? usable.find((d) => d.id === k.photoDocId) ?? latest("PHOTO");
  return { k, f: f ?? null, name: fullName(k), photo, files: { cv: latest("CV"), diploma: latest("EDUCATION_CERTIFICATE"), reference: latest("WORK_CERTIFICATE"), passport: latest("PASSPORT"), oldVisas: usable.filter((d) => d.category === "OLD_VISA") } };
}
export type IFormSheet = Awaited<ReturnType<typeof iformSheet>>;

/** The 17 numbered points of the I-Form plus its closing block, in English like the original form. An empty answer stays empty: nothing is guessed. */
export function iformItems({ k, f, photo, files }: IFormSheet): IFormItem[] {
  const noVisas = f?.hadVisas === false, visas = f?.visas ?? [], kids = f?.kids ?? [];
  const visaLine = (v: IFormVisa | undefined) => (v ? [land(v.country) ?? "—", `issued ${dmy(v.issuedOn) ?? "—"}`, `expires ${dmy(v.expiresOn) ?? "—"}`].join(" / ") : null);
  const noKids = f?.childrenInCare === false || k.children === 0;
  const spouse = [f?.spouseFirstName, f?.spouseLastName, f?.spouseBirthDate, f?.spouseBirthPlace].some(Boolean);
  const notMarried = !spouse && k.maritalStatus && k.maritalStatus !== "MARRIED" ? `Not applicable (${MARITAL[k.maritalStatus]})` : null;
  const given = [k.firstName, k.secondName].filter(Boolean).join(" ");
  return [
    { no: "1", rows: [{ q: "Name/Surname", a: k.lastName ? `${given} / ${k.lastName}` : given }] },
    { no: "2", rows: [{ q: "CV", a: filed(files.cv), file: true }] },
    { no: "3", rows: [{ q: "Diploma/certificate", a: filed(files.diploma), file: true }, { q: "Reference Letter (by your last job) (scanned)", a: filed(files.reference), file: true }] },
    { no: "4", rows: [{ q: "Passport copy (scanned)", a: filed(files.passport), file: true }, { q: "Photo (47 mm x 36 mm) jpg", a: photo ? `Attached: shown at the top of this form (${photo.fileName})` : null, file: true }] },
    { no: "5", rows: [{ q: "Father's name", a: k.fatherName }] },
    { no: "6", rows: [{ q: "Mother's name", a: k.motherName }] },
    { no: "7", rows: [{ q: "Mobile number", a: k.phone ? (k.whatsapp && k.whatsapp !== k.phone ? `${k.phone} (WhatsApp ${k.whatsapp})` : k.phone) : k.whatsapp }] },
    { no: "8", rows: [{ q: "No. of children", a: k.children === null ? null : String(k.children) }] },
    { no: "9", rows: [{ q: "Applicant's home address", a: [k.address, k.city, land(k.residenceCountry)].filter(Boolean).join(", ") || null }] },
    { no: "10", rows: [{ q: "Previous stays in Albania?", a: f?.previousStays ?? null }] },
    { no: "11", rows: [
      { q: "Other visas (issued during the past three years) and their period of validity", a: visas.length ? visas.map(visaLine).join("\n") : noVisas ? "No visas" : null },
      { q: "Scanned copies of those visas", a: files.oldVisas.length ? `Attached: ${files.oldVisas.length} file(s)` : noVisas ? "Not needed (no visas)" : null, file: true },
    ] },
    { no: "12", rows: [{ q: "E-mail address", a: k.email }] },
    { no: "13", rows: [
      { q: "Have you been issued visas by Albania or other countries?", a: yes(f?.hadVisas) },
      { q: "Have you ever been refused a visa application?", a: f?.visaRefused ? `Yes${f.refusalNote ? `: ${f.refusalNote}` : ""}` : yes(f?.visaRefused) },
    ] },
    { no: "14", rows: [
      { q: "First visa: country of issue / date of issue / expiry date", a: visaLine(visas[0]) ?? (noVisas ? "No visas" : null) },
      { q: "Second visa: country of issue", a: visas[1] ? land(visas[1].country) : noVisas || visas.length === 1 ? "None" : null },
    ] },
    { no: "15", rows: [
      { q: "Do you have children in your care?", a: yes(f?.childrenInCare) },
      { q: "Number of underage children in your care", a: f?.underageChildren != null ? String(f.underageChildren) : f?.childrenInCare === false ? "0" : null },
    ] },
    { no: "16", rows: [kids.length
      ? { q: "Children's personal information (Surname/Name/Birthdate/Gender)", a: `${kids.length} child(ren)`, table: kids.map((x) => [x.lastName, x.firstName, dmy(x.birthDate), x.gender === "MALE" ? "Male" : x.gender === "FEMALE" ? "Female" : null]) }
      : { q: "Children's personal information (Surname/Name/Birthdate/Gender)", a: noKids ? "No children" : null }] },
    { no: "17", rows: [
      { q: "Spouse's first name", a: f?.spouseFirstName ?? notMarried },
      { q: "Spouse's family name", a: f?.spouseLastName ?? notMarried },
      { q: "Spouse's date of birth", a: dmy(f?.spouseBirthDate) ?? notMarried },
      { q: "Spouse's place of birth", a: f?.spouseBirthPlace ?? notMarried },
    ] },
    { no: "", rows: [
      { q: "Number of previous entries in Albania", a: f?.albaniaEntries != null ? String(f.albaniaEntries) : null },
      { q: "Last visa copy", a: filed(files.oldVisas[0]) ?? (noVisas ? "Not needed (no visas)" : null), file: true },
    ] },
  ];
}
/** What is still empty, for the candidate page and the form footer. */
export const iformMissing = (items: IFormItem[]) => items.flatMap((i) => i.rows.filter((r) => !r.a).map((r) => ({ no: i.no, q: r.q, file: !!r.file })));

/** Opening or downloading the form is written in the history: it holds family and passport details. */
export async function iformOpened(c: Ctx, sheet: IFormSheet) {
  await audit(db, c, { action: "IFORM_PRINTED", entity: "candidate", entityId: sheet.k.id, summary: `${sheet.k.ref} I-Form` });
}
