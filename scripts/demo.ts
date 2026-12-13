// Fills ONLY the practice copy with invented people and companies. Every name starts with TEST.
import { readFileSync, writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { db, pool, s } from "../src/db";
import { seedCatalogues } from "../src/db/seed-data";
import { ROLE } from "../src/lib/labels";
import type { Role } from "../src/lib/perms";
import * as B from "../src/server/business";
import { contextFor, hashPassword, today, type Ctx } from "../src/server/core";
import { reviewDocument, uploadDocument, type DocCategory } from "../src/server/files";
import * as F from "../src/server/finance";
import { saveCampaign } from "../src/server/mail";
import { createApplication, createCandidate, moveStage, saveInterview } from "../src/server/people";
import { createShareLink, linkByToken, submitDecision } from "../src/server/sharing";
import { randomInt, randomUUID } from "node:crypto";

const name = (await db.execute(sql`select current_database() as n`)).rows[0].n as string;
if (!name.endsWith("_practice")) { console.error(`Refused: test data belongs only in the practice copy, not in "${name}".`); process.exit(1); }
await seedCatalogues(db);
if ((await db.select({ id: s.users.id }).from(s.users).limit(1)).length) { console.log("The practice copy already has its test data."); await pool.end(); process.exit(0); }

const words = "river bridge olive amber cedar harbor lemon marble north ocean pearl quartz silver tulip velvet willow".split(" "), pw = () => `${words[randomInt(16)]}-${words[randomInt(16)]}-${randomInt(100000, 999999)}`;
const logins: string[] = [], U = {} as Record<Role, Ctx>;
async function account(role: Role, email: string, full: string, extra: Partial<typeof s.users.$inferInsert> = {}) {
  const password = pw(); const [u] = await db.insert(s.users).values({ email: `${email}@practice.test`, name: full, role, passwordHash: await hashPassword(password), ...extra }).returning();
  logins.push(`${ROLE[role].padEnd(20)} ${`${email}@practice.test`.padEnd(28)} ${password}`); U[role] = await contextFor(u);
}
await account("SUPER_ADMIN", "manager", "TEST Main Manager");
await account("ADMIN_MANAGER", "admin", "TEST Admin Manager", { baseSalary: "900", salaryCurrency: "EUR" });
await account("ACCOUNTING", "accounting", "TEST Accounting", { baseSalary: "800", salaryCurrency: "EUR" });
await account("COMMERCIAL_MANAGER", "commercial", "TEST Commercial Manager", { baseSalary: "850", salaryCurrency: "EUR" });
await account("HR_MANAGER", "hr", "TEST HR Manager", { baseSalary: "800", salaryCurrency: "EUR" });
await account("RECRUITER", "recruiter", "TEST Recruiter", { baseSalary: "650", salaryCurrency: "EUR" });
await account("RECEPTION", "reception", "TEST Reception", { baseSalary: "60000", salaryCurrency: "ALL" });
const boss = U.SUPER_ADMIN, rec = U.RECRUITER, eur = async (cur: "EUR" | "ALL" | "TND" = "EUR") => (await db.select().from(s.accounts).where(eq(s.accounts.currency, cur)).limit(1))[0].id, box = await eur();
const prof = new Map((await db.select().from(s.professions)).map((p) => [p.name, p.id])), dept = (await db.select().from(s.departments)).find((d) => d.countryCode === "IT")?.id ?? null;

/* prices and partners */
const svc = { IT: await B.saveService(boss, { name: "TEST Italy work contract", countryCode: "IT", departmentId: dept, kind: "RECRUITMENT", active: true }), DE: await B.saveService(boss, { name: "TEST Germany work visa", countryCode: "DE", kind: "VISA", active: true }), AL: await B.saveService(boss, { name: "TEST Albania work permit", countryCode: "AL", kind: "RECRUITMENT", active: true }), CA: await B.saveService(boss, { name: "TEST Canada file (no price yet)", countryCode: "CA", kind: "VISA", active: true }) };
for (const [k, c, a, adv] of [["IT", "2000", "1800", "500"], ["DE", "2500", "2300", "500"], ["AL", "900", "800", "200"]] as const) { await F.setPrice(boss, { serviceId: svc[k].id, partyType: "CANDIDATE", mode: "PAID", amount: c, advance: adv, currency: "EUR" }); await F.setPrice(boss, { serviceId: svc[k].id, partyType: "AGENCY", mode: "PAID", amount: a, currency: "EUR" }); }
const hotel = await B.saveBusiness(boss, "employers", { name: "TEST Hotel Roma", countryCode: "IT", city: "Roma", contactPerson: "TEST Giulia", email: "hotel@employer.test", industry: "Hotels", status: "ACTIVE" }, undefined, { mode: "PAID", amount: "300", currency: "EUR" });
const bau = await B.saveBusiness(boss, "employers", { name: "TEST Bau Berlin", countryCode: "DE", city: "Berlin", contactPerson: "TEST Jonas", email: "bau@employer.test", industry: "Construction", status: "ACTIVE" }, undefined, { mode: "FREE", currency: "EUR" });
await B.saveBusiness(boss, "employers", { name: "TEST Farma Fier", countryCode: "AL", city: "Fier", email: "farma@employer.test", industry: "Agriculture", status: "PROSPECT", followUpOn: today() });
const tunis = await B.saveBusiness(boss, "agencies", { name: "TEST Agency Tunis", countryCode: "TN", city: "Tunis", contactPerson: "TEST Sami", email: "tunis@agency.test", status: "ACTIVE" });
await B.saveAgreement(boss, "AGENCY", tunis.id, { title: "TEST Italy agreement", expectedCandidates: 20, startsOn: today() }, { serviceId: svc.IT.id, mode: "PAID", amount: "1600", currency: "EUR" });
const cairo = await B.saveBusiness(boss, "agencies", { name: "TEST Agency Cairo", countryCode: "EG", city: "Cairo", email: "cairo@agency.test", status: "ACTIVE" });
const supply = await B.saveBusiness(boss, "recruiters", { name: "TEST Dhaka Recruiting", countryCode: "BD", city: "Dhaka", email: "dhaka@supplier.test", professionsSupplied: "Welder, Mason", status: "ACTIVE" }, undefined, { mode: "PAID", amount: "1000", advance: "300", currency: "EUR" });
const jobs = { hotel: await B.saveJob(boss, { employerId: hotel.id, title: "TEST Cook for a hotel", professionId: prof.get("Cook"), workers: 4, destination: "IT", location: "Roma", salary: "1500", salaryCurrency: "EUR", contractMonths: 12, accommodation: true, meals: true, languages: ["it"], minExperience: 2, assignedTo: rec.user.id }), bau: await B.saveJob(boss, { employerId: bau.id, title: "TEST Welder", professionId: prof.get("Welder"), workers: 10, destination: "DE", location: "Berlin", salary: "2400", salaryCurrency: "EUR", minExperience: 3 }) };

/* people */
const img = (n: number) => readFileSync(`assets/practice/person-${n}.jpg`), video = readFileSync("assets/practice/video.mp4");
const paper = (title: string, who: string) => new Promise<Buffer>((ok) => { const d = new PDFDocument({ size: "A5" }), b: Buffer[] = []; d.on("data", (x) => b.push(x)).on("end", () => ok(Buffer.concat(b))); d.fontSize(24).text("TEST DOCUMENT"); d.moveDown().fontSize(14).text(`${title}\n${who}\n\nInvented for practice. Not a real document.`); d.end(); });
type P = { f: string; l: string; nat: string; job: string; dest: "IT" | "DE" | "AL" | "CA"; stage: string; agency?: string; sup?: string; employer?: string; jobId?: string; paid?: string; langs: string[]; exp: number; share?: boolean; by?: Ctx; payer?: "AGENCY" | "CANDIDATE" };
const people: P[] = [
  { f: "Youssef", l: "Ben Test", nat: "TN", job: "Cook", dest: "IT", stage: "EMPLOYER_REVIEW", agency: tunis.id, employer: hotel.id, jobId: jobs.hotel.id, langs: ["ar", "fr", "it"], exp: 6, share: true, payer: "AGENCY" },
  { f: "Mariem", l: "Testouri", nat: "TN", job: "Waiter", dest: "IT", stage: "READY", agency: tunis.id, employer: hotel.id, langs: ["ar", "fr"], exp: 3, share: true, payer: "AGENCY" },
  { f: "Rahim", l: "Testuddin", nat: "BD", job: "Welder", dest: "DE", stage: "VISA_APPLICATION", sup: supply.id, employer: bau.id, jobId: jobs.bau.id, paid: "500", langs: ["bn", "en"], exp: 8, share: true },
  { f: "Karim", l: "Testhossain", nat: "BD", job: "Mason", dest: "IT", stage: "CONTRACT_SIGNED", sup: supply.id, paid: "2000", langs: ["bn", "en"], exp: 5, share: true },
  { f: "Arben", l: "Testaj", nat: "AL", job: "Truck driver", dest: "DE", stage: "DOCS_REQUIRED", langs: ["sq", "it"], exp: 10 },
  { f: "Fatma", l: "Testouni", nat: "EG", job: "Nurse", dest: "DE", stage: "INTERVIEW", agency: cairo.id, langs: ["ar", "en"], exp: 4, share: true, payer: "AGENCY" },
  { f: "Sunil", l: "Testapa", nat: "NP", job: "Agricultural worker", dest: "AL", stage: "WORK_PERMIT", paid: "200", langs: ["ne", "en"], exp: 2 },
  { f: "Priya", l: "Testkumari", nat: "IN", job: "Housekeeper", dest: "IT", stage: "COMPLETED", paid: "2000", langs: ["hi", "en"], exp: 7, share: true },
  { f: "Omar", l: "Testaoui", nat: "MA", job: "Electrician", dest: "CA", stage: "INTERNAL_REVIEW", langs: ["ar", "fr"], exp: 9, share: true },
  { f: "Elira", l: "Testi", nat: "AL", job: "Cook", dest: "IT", stage: "NEW", langs: ["sq", "it", "en"], exp: 4, share: true },
];
const made: { id: string; app: string; p: P }[] = [];
for (const [n, p] of people.entries()) {
  const c = p.by ?? rec, k = await createCandidate(c, { firstName: p.f, lastName: p.l, nationality: p.nat, residenceCountry: p.nat, gender: ["Mariem", "Fatma", "Priya", "Elira"].includes(p.f) ? "FEMALE" : "MALE", dateOfBirth: `19${85 + n}-0${(n % 9) + 1}-15`, phone: `+000 555 01${String(n).padStart(2, "0")}00`, email: `candidate${n + 1}@people.test`, passportNo: `TEST${String(1000 + n)}`, passportExpiresOn: n === 4 ? null : `20${29 + (n % 4)}-06-30`, mainProfessionId: prof.get(p.job), yearsExperience: p.exp, skills: ["TEST skill", p.job], languages: p.langs.map((code, i) => ({ code, level: i ? "GOOD" : "NATIVE" })), experience: `TEST: ${p.exp} years as ${p.job.toLowerCase()}.`, education: "TEST school", availability: "WITHIN_MONTH", preferredDestination: p.dest, agencyId: p.agency, recruiterId: p.sup, sourceType: p.agency ? "AGENCY" : p.sup ? "RECRUITMENT_COMPANY" : "DIRECT", shareConsent: !!p.share, emailConsent: n % 2 === 0, preferredLocale: p.nat === "AL" ? "sq" : ["TN", "MA"].includes(p.nat) ? "fr" : p.nat === "EG" ? "ar" : "en", notes: "TEST person, invented" });
  const up = async (category: DocCategory, nm: string, data: Buffer, ok = true) => { const d = await uploadDocument(c, { ownerType: "CANDIDATE", ownerId: k.id, candidateId: k.id, category }, { name: nm, data }); if (ok) await reviewDocument(boss, d.id, "APPROVED"); };
  if (n !== 9) await up("PHOTO", "photo.jpg", img((n % 4) + 1));
  if (n !== 4) await up("PASSPORT", "passport.pdf", await paper("Passport", `${p.f} ${p.l}`), n % 3 !== 0);
  if (n < 8) await up("CV", "cv.pdf", await paper("CV", `${p.f} ${p.l}`));
  if (p.share) await up("INTRO_VIDEO", "introduction.mp4", video, n !== 8);
  const a = await createApplication(boss, k.id, { destination: p.dest, serviceId: svc[p.dest].id, employerId: p.employer, jobId: p.jobId, agencyId: p.agency, recruiterId: p.sup, payer: p.payer ?? "CANDIDATE", assignedTo: rec.user.id });
  if (p.stage !== "NEW") await moveStage(boss, a.id, p.stage, "TEST");
  if (p.paid) await F.recordPayment(boss, { direction: "IN", partyType: "CANDIDATE", partyId: k.id, applicationId: a.id, amount: p.paid, currency: "EUR", method: n % 2 ? "CASH" : "BANK_TRANSFER", bankRef: n % 2 ? null : "TEST-REF", accountId: box, paidOn: today(), idempotencyKey: randomUUID(), confirmNow: true });
  made.push({ id: k.id, app: a.id, p });
}
// One person with two countries: one file, two applications.
await createApplication(boss, made[4].id, { destination: "IT", serviceId: svc.IT.id, payer: "CANDIDATE", assignedTo: rec.user.id });
/* money */
await F.recordPayment(rec, { direction: "IN", partyType: "CANDIDATE", partyId: made[2].id, applicationId: made[2].app, amount: "200", currency: "EUR", method: "CASH", accountId: box, paidOn: today(), idempotencyKey: randomUUID(), note: "TEST: waits for confirmation" });
await F.recordPayment(boss, { direction: "OUT", partyType: "SUPPLIER", partyId: supply.id, amount: "300", currency: "EUR", method: "BANK_TRANSFER", bankRef: "TEST-OUT", accountId: box, paidOn: today(), idempotencyKey: randomUUID(), confirmNow: true });
await F.recordPayment(boss, { direction: "IN", partyType: "AGENCY", partyId: tunis.id, amount: "2000", currency: "EUR", method: "BANK_TRANSFER", bankRef: "TEST-AG", accountId: box, paidOn: today(), idempotencyKey: randomUUID(), confirmNow: true });
const cats = await db.select().from(s.expenseCategories), cat = (n: string) => cats.find((x) => x.name === n)!.id;
const rent = await F.createExpense(U.ACCOUNTING, { categoryId: cat("Rent"), description: "TEST office rent", vendor: "TEST landlord", amount: "400", currency: "EUR", incurredOn: today(), idempotencyKey: randomUUID() }); await F.decideExpense(boss, rent.id, true);
await F.createExpense(rec, { categoryId: cat("Internet"), description: "TEST internet", amount: "3000", currency: "ALL", incurredOn: today(), idempotencyKey: randomUUID() });
const ob = (await F.candidateAccount(boss, made[3].id)).obligations.find((o) => o.partyType === "CANDIDATE")!, inv = await F.draftInvoice(boss, [ob.id]); await F.issueInvoice(boss, inv.id);
/* employer link with answers */
const link = await createShareLink(boss, { title: "TEST Cooks and waiters for Roma", employerId: hotel.id, jobId: jobs.hotel.id, contactName: "TEST Giulia", contactEmail: "hotel@employer.test", message: "TEST list. Please choose.", days: 30, candidateIds: [made[0].id, made[1].id, made[9].id, made[7].id] }), l = await linkByToken(link.token);
await submitDecision(l, { candidateId: made[0].id, decision: "APPROVED", comment: "TEST: very good", reviewerName: "TEST Giulia" }); await submitDecision(l, { candidateId: made[1].id, decision: "INTERVIEW", reviewerName: "TEST Giulia" });
await saveInterview(boss, made[5].app, { startsAt: new Date(Date.now() + 3 * 864e5), mode: "VIDEO", location: "TEST meeting room", status: "SCHEDULED" });
await B.saveTask(boss, { title: "TEST: call the candidate about the passport", assignedTo: rec.user.id, candidateId: made[4].id, dueAt: new Date(Date.now() + 864e5), priority: "HIGH" });
const [ny] = await db.select().from(s.emailTemplates).limit(1); if (ny) await saveCampaign(boss, { name: "TEST New Year 2027", content: ny.content, filter: {} });
/* outside accounts */
await account("AGENCY_USER", "agency", "TEST Agency Tunis login", { agencyId: tunis.id });
await account("EMPLOYER_USER", "employer", "TEST Hotel Roma login", { employerId: hotel.id });
await account("CANDIDATE_USER", "candidate", "Rahim Testuddin", { candidateId: made[2].id });
await createCandidate(U.AGENCY_USER, { firstName: "Nour", lastName: "Testine", nationality: "TN", phone: "+000 555 0199", mainProfessionId: prof.get("Waiter") }, { draft: "AGENCY" });

writeFileSync("PRACTICE_LOGINS.txt", `GLOBE BRIDGE CRM - PRACTICE COPY (invented data only)\nOpen: http://localhost:3201\n\n${"Role".padEnd(20)} ${"E-mail".padEnd(28)} Password\n${logins.join("\n")}\n\nEmployer link to try without a login:\nhttp://localhost:3201/r/${link.token}\n`, { mode: 0o600 });
console.log("Practice copy filled with test data. Logins are in PRACTICE_LOGINS.txt");
await pool.end();
