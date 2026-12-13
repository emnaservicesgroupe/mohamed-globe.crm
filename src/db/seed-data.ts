import { sql } from "drizzle-orm";
import { DEFAULT_ROLE_PERMISSIONS, type Role } from "@/lib/perms";
import { s, type Q } from "./index";

const ISO = "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW".split(" ");
const DEST = ["AL", "IT", "DE", "CA", "FR", "ES", "PT", "GR", "HR", "RO", "PL", "MT", "SA", "AE", "QA"];
export const STAGES: [string, string, "MAIN" | "SIDE"][] = [
  ["NEW", "New Candidate", "MAIN"], ["DOCS_REQUIRED", "Documents Required", "MAIN"], ["DOCS_RECEIVED", "Documents Received", "MAIN"], ["INTERNAL_REVIEW", "Under Internal Review", "MAIN"],
  ["READY", "Ready for Employer", "MAIN"], ["SUBMITTED", "Submitted to Employer", "MAIN"], ["EMPLOYER_REVIEW", "Employer Reviewing", "MAIN"], ["SHORTLISTED", "Shortlisted", "MAIN"], ["EMPLOYER_APPROVED", "Employer Approved", "MAIN"],
  ["INTERVIEW", "Interview Scheduled", "MAIN"], ["INTERVIEW_PASSED", "Interview Passed", "MAIN"], ["OFFER", "Job Offer Received", "MAIN"], ["CONTRACT_PREPARED", "Contract Prepared", "MAIN"], ["CONTRACT_SIGNED", "Contract Signed", "MAIN"],
  ["WORK_PERMIT", "Work Permit Process", "MAIN"], ["EMBASSY", "Embassy Appointment", "MAIN"], ["VISA_APPLICATION", "Visa Application", "MAIN"], ["VISA_APPROVED", "Visa Approved", "MAIN"], ["TRAVEL", "Travel Arranged", "MAIN"], ["ARRIVED", "Arrived", "MAIN"], ["COMPLETED", "Completed", "MAIN"],
  ["REJECTED", "Rejected", "SIDE"], ["CANCELLED", "Cancelled", "SIDE"], ["ON_HOLD", "On Hold", "SIDE"], ["MISSING_INFO", "Missing Information", "SIDE"],
];
const PROFESSIONS: Record<string, string> = {
  Construction: "Electrician|Welder|Mason|Carpenter|Plumber|Painter|Tiler|Plasterer|Steel fixer|Scaffolder|Roofer|Heavy equipment operator|Crane operator|Construction labourer|Site supervisor",
  Hospitality: "Chef|Cook|Kitchen helper|Waiter|Barista|Bartender|Receptionist|Housekeeper|Hotel manager|Pizza maker|Dishwasher",
  Manufacturing: "Production worker|Machine operator|CNC operator|Tailor|Packer|Quality controller|Warehouse worker|Forklift driver",
  Agriculture: "Agricultural worker|Greenhouse worker|Livestock worker|Fruit picker|Tractor driver",
  Transport: "Truck driver|Bus driver|Delivery driver|Car mechanic|Car washer|Logistics coordinator",
  Healthcare: "Nurse|Caregiver|Doctor|Physiotherapist|Pharmacist|Medical assistant",
  Engineering: "Civil engineer|Mechanical engineer|Electrical engineer|Software developer|Technician",
  Services: "Cleaner|Security guard|Hairdresser|Babysitter|Gardener|Sales assistant|Office assistant|Accountant",
};
const EXPENSES = ["Rent", "Electricity", "Water", "Internet", "Phone", "Office supplies", "Furniture and equipment", "Transport", "Accommodation", "Marketing", "Subscriptions", "Professional fees", "Taxes", "Government and visa fees", "Other"];
export const NEW_YEAR = {
  en: { subject: "Happy New Year, {{first_name}}!", body: "Dear {{first_name}},\n\nOn behalf of everyone at Globe Bridge Solutions, we wish you and your family a happy, healthy and successful New Year.\n\nThank you for your trust. We look forward to continuing to support your international career.\n\nWarm regards,\nGlobe Bridge Solutions" },
  ar: { subject: "كل عام وأنتم بخير يا {{first_name}}", body: "عزيزي/عزيزتي {{first_name}}،\n\nيتقدم إليكم فريق Globe Bridge Solutions بأطيب التهاني بمناسبة العام الجديد، متمنين لكم ولعائلتكم عاماً مليئاً بالصحة والسعادة والنجاح.\n\nنشكركم على ثقتكم بنا، ويسعدنا مواصلة دعمكم في مسيرتكم المهنية الدولية.\n\nمع أطيب التحيات،\nGlobe Bridge Solutions" },
  fr: { subject: "Bonne année, {{first_name}} !", body: "Bonjour {{first_name}},\n\nToute l'équipe de Globe Bridge Solutions vous souhaite, ainsi qu'à votre famille, une excellente année, pleine de santé, de bonheur et de réussite.\n\nMerci de votre confiance. Nous serons heureux de continuer à vous accompagner dans votre parcours professionnel à l'international.\n\nCordialement,\nGlobe Bridge Solutions" },
  sq: { subject: "Gëzuar Vitin e Ri, {{first_name}}!", body: "I/E dashur {{first_name}},\n\nNë emër të gjithë ekipit të Globe Bridge Solutions, ju urojmë juve dhe familjes suaj një Vit të Ri plot shëndet, lumturi dhe suksese.\n\nJu falënderojmë për besimin. Mezi presim të vazhdojmë t'ju mbështesim në karrierën tuaj ndërkombëtare.\n\nMe respekt,\nGlobe Bridge Solutions" },
};

/** Catalogues only: no people, no companies, no money. Safe to run again. */
export async function seedCatalogues(q: Q) {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  await q.insert(s.countries).values(ISO.map((code) => ({ code, name: names.of(code) ?? code, isDestination: DEST.includes(code), sort: DEST.includes(code) ? DEST.indexOf(code) : 100 }))).onConflictDoNothing();
  await q.insert(s.stages).values(STAGES.map(([code, name, kind], i) => ({ code, name, kind, sort: (i + 1) * 10 }))).onConflictDoNothing();
  await q.insert(s.professions).values(Object.entries(PROFESSIONS).flatMap(([sector, l]) => l.split("|").map((name) => ({ name, sector })))).onConflictDoNothing();
  await q.insert(s.departments).values([{ name: "Albania Department", countryCode: "AL" }, { name: "Italy Department", countryCode: "IT" }, { name: "Germany Department", countryCode: "DE" }, { name: "Canada Department", countryCode: "CA" }, { name: "Visa Services", countryCode: null }]).onConflictDoNothing();
  await q.insert(s.expenseCategories).values(EXPENSES.map((name) => ({ name }))).onConflictDoNothing();
  await q.insert(s.accounts).values([{ name: "Cash box EUR", kind: "CASH" as const, currency: "EUR" as const }, { name: "Cash box ALL", kind: "CASH" as const, currency: "ALL" as const }, { name: "Cash box TND", kind: "CASH" as const, currency: "TND" as const }, { name: "Bank EUR", kind: "BANK" as const, currency: "EUR" as const }, { name: "Bank ALL", kind: "BANK" as const, currency: "ALL" as const }, { name: "Bank USD", kind: "BANK" as const, currency: "USD" as const }, { name: "Bank CAD", kind: "BANK" as const, currency: "CAD" as const }]).onConflictDoNothing();
  await q.insert(s.emailTemplates).values({ name: "New Year greeting", content: NEW_YEAR }).onConflictDoNothing();
  const [{ n }] = await q.select({ n: sql<number>`count(*)::int` }).from(s.rolePermissions);
  if (!n) await q.insert(s.rolePermissions).values((Object.keys(DEFAULT_ROLE_PERMISSIONS) as Role[]).filter((r) => r !== "SUPER_ADMIN").flatMap((role) => DEFAULT_ROLE_PERMISSIONS[role].map((permission) => ({ role, permission }))));
}
