import { sql } from "drizzle-orm";
import {
  bigserial, boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey,
  text, timestamp, uniqueIndex, uuid, type AnyPgColumn,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
/** Three decimals because TND has millimes. Read as string, never as a JS float. */
const money = (name: string) => numeric(name, { precision: 14, scale: 3 });

export const currencyEnum = pgEnum("currency", ["EUR", "ALL", "TND", "USD", "CAD"]);
export const partyEnum = pgEnum("party_type", ["CANDIDATE", "AGENCY", "SUPPLIER", "EMPLOYER", "STAFF", "VENDOR"]);
export const roleEnum = pgEnum("role", [
  "SUPER_ADMIN", "ADMIN_MANAGER", "ACCOUNTING", "COMMERCIAL_MANAGER", "HR_MANAGER", "RECRUITER",
  "RECEPTION", "AGENCY_USER", "EMPLOYER_USER", "CANDIDATE_USER",
]);

/* ---------- people, access, audit ---------- */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  status: text("status", { enum: ["ACTIVE", "DISABLED"] }).notNull().default("ACTIVE"),
  locale: text("locale", { enum: ["en", "ar", "fr", "sq"] }).notNull().default("en"),
  timezone: text("timezone").notNull().default("Europe/Tirane"),
  agencyId: uuid("agency_id").references((): AnyPgColumn => agencies.id),
  employerId: uuid("employer_id").references((): AnyPgColumn => employers.id),
  candidateId: uuid("candidate_id").references((): AnyPgColumn => candidates.id),
  permsExtra: text("perms_extra").array().notNull().default(sql`'{}'`),
  permsDenied: text("perms_denied").array().notNull().default(sql`'{}'`),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  totpLastStep: integer("totp_last_step"),
  baseSalary: money("base_salary"),
  salaryCurrency: currencyEnum("salary_currency"),
  lastLoginAt: at("last_login_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`)]);

export const sessions = pgTable("sessions", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  mfaPending: boolean("mfa_pending").notNull().default(false),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
  expiresAt: at("expires_at").notNull(),
}, (t) => [index("sessions_user_ix").on(t.userId)]);

export const rateEvents = pgTable("rate_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  key: text("key").notNull(),
  at: at("at").notNull().defaultNow(),
}, (t) => [index("rate_events_ix").on(t.key, t.at)]);

export const rolePermissions = pgTable("role_permissions", {
  role: roleEnum("role").notNull(),
  permission: text("permission").notNull(),
}, (t) => [primaryKey({ columns: [t.role, t.permission] })]);

export const auditLogs = pgTable("audit_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: at("at").notNull().defaultNow(),
  actorId: uuid("actor_id").references(() => users.id),
  actorLabel: text("actor_label").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  summary: text("summary").notNull().default(""),
  before: jsonb("before"),
  after: jsonb("after"),
  ip: text("ip"),
}, (t) => [index("audit_entity_ix").on(t.entity, t.entityId), index("audit_at_ix").on(t.at)]);

export const counters = pgTable("counters", { key: text("key").primaryKey(), value: integer("value").notNull().default(0) });

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  secretEnc: text("secret_enc"),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/* ---------- catalogues ---------- */
export const countries = pgTable("countries", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  isDestination: boolean("is_destination").notNull().default(false),
  sort: integer("sort").notNull().default(100),
});
export const professions = pgTable("professions", {
  id: id(), name: text("name").notNull().unique(), sector: text("sector").notNull(), active: boolean("active").notNull().default(true),
});
export const departments = pgTable("departments", {
  id: id(), name: text("name").notNull().unique(), countryCode: text("country_code").references(() => countries.code), active: boolean("active").notNull().default(true),
});
export const stages = pgTable("stages", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  sort: integer("sort").notNull(),
  kind: text("kind", { enum: ["MAIN", "SIDE"] }).notNull().default("MAIN"),
  active: boolean("active").notNull().default(true),
});

/* ---------- businesses: three separate registers ---------- */
const company = () => ({
  id: id(),
  name: text("name").notNull(),
  logoDocId: uuid("logo_doc_id").references((): AnyPgColumn => documents.id),
  countryCode: text("country_code").references(() => countries.code),
  city: text("city"),
  address: text("address"),
  website: text("website"),
  contactPerson: text("contact_person"),
  email: text("email"),
  phone: text("phone"),
  whatsapp: text("whatsapp"),
  notes: text("notes"),
  status: text("status", { enum: ["PROSPECT", "ACTIVE", "ARCHIVED"] }).notNull().default("ACTIVE"),
  followUpOn: date("follow_up_on"),
  assignedTo: uuid("assigned_to").references((): AnyPgColumn => users.id),
  createdBy: uuid("created_by").references((): AnyPgColumn => users.id),
  createdAt: createdAt(),
});
export const employers = pgTable("employers", { ...company(), industry: text("industry") }, (t) => [uniqueIndex("employers_name_uq").on(sql`lower(${t.name})`, sql`coalesce(${t.countryCode},'')`)]);
export const agencies = pgTable("agencies", { ...company() }, (t) => [uniqueIndex("agencies_name_uq").on(sql`lower(${t.name})`, sql`coalesce(${t.countryCode},'')`)]);
export const recruiters = pgTable("recruiters", { ...company(), professionsSupplied: text("professions_supplied") }, (t) => [uniqueIndex("recruiters_name_uq").on(sql`lower(${t.name})`, sql`coalesce(${t.countryCode},'')`)]);

/* ---------- candidates ---------- */
export const candidates = pgTable("candidates", {
  id: id(),
  ref: text("ref").notNull().unique(),
  firstName: text("first_name").notNull(),
  secondName: text("second_name"),
  lastName: text("last_name"),
  dateOfBirth: date("date_of_birth"),
  placeOfBirth: text("place_of_birth"),
  fatherName: text("father_name"),
  motherName: text("mother_name"),
  gender: text("gender", { enum: ["MALE", "FEMALE"] }),
  nationality: text("nationality").references(() => countries.code),
  residenceCountry: text("residence_country").references(() => countries.code),
  city: text("city"),
  address: text("address"),
  phone: text("phone"),
  phoneNorm: text("phone_norm"),
  whatsapp: text("whatsapp"),
  email: text("email"),
  languages: jsonb("languages").$type<{ code: string; level: string }[]>().notNull().default([]),
  maritalStatus: text("marital_status", { enum: ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] }),
  children: integer("children"),
  passportNo: text("passport_no"),
  passportNorm: text("passport_norm"),
  passportNationality: text("passport_nationality").references(() => countries.code),
  passportIssuedOn: date("passport_issued_on"),
  passportExpiresOn: date("passport_expires_on"),
  passportIssuingCountry: text("passport_issuing_country").references(() => countries.code),
  passportVerified: boolean("passport_verified").notNull().default(false),
  mainProfessionId: uuid("main_profession_id").references(() => professions.id),
  yearsExperience: integer("years_experience"),
  experience: text("experience"),
  education: text("education"),
  certificates: text("certificates"),
  skills: text("skills").array().notNull().default(sql`'{}'`),
  expectedSalary: money("expected_salary"),
  expectedSalaryCurrency: currencyEnum("expected_salary_currency"),
  availability: text("availability", { enum: ["IMMEDIATE", "WITHIN_MONTH", "LATER", "NOT_AVAILABLE"] }),
  availableFrom: date("available_from"),
  preferredPosition: text("preferred_position"),
  preferredDestination: text("preferred_destination").references(() => countries.code),
  sourceType: text("source_type", { enum: ["DIRECT", "AGENCY", "RECRUITMENT_COMPANY", "WEBSITE", "STAFF", "OTHER"] }).notNull().default("DIRECT"),
  recruiterId: uuid("recruiter_id").references(() => recruiters.id),
  agencyId: uuid("agency_id").references(() => agencies.id),
  departmentId: uuid("department_id").references(() => departments.id),
  assignedTo: uuid("assigned_to").references((): AnyPgColumn => users.id),
  photoDocId: uuid("photo_doc_id").references((): AnyPgColumn => documents.id),
  displayName: text("display_name"),
  shareConsent: boolean("share_consent").notNull().default(false),
  shareConsentAt: at("share_consent_at"),
  emailConsent: boolean("email_consent").notNull().default(false),
  unsubscribedAt: at("unsubscribed_at"),
  unsubToken: text("unsub_token").notNull().unique(),
  preferredLocale: text("preferred_locale", { enum: ["en", "ar", "fr", "sq"] }).notNull().default("en"),
  status: text("status", { enum: ["DRAFT", "ACTIVE", "ARCHIVED"] }).notNull().default("ACTIVE"),
  draftOrigin: text("draft_origin", { enum: ["AI", "AGENCY", "WEBSITE"] }),
  extraction: jsonb("extraction"),
  isTest: boolean("is_test").notNull().default(false),
  notes: text("notes"),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").references((): AnyPgColumn => users.id),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  archivedAt: at("archived_at"),
  archiveReason: text("archive_reason"),
}, (t) => [
  uniqueIndex("candidates_passport_uq").on(t.passportNorm).where(sql`passport_norm is not null and status <> 'ARCHIVED'`),
  index("candidates_phone_ix").on(t.phoneNorm),
  index("candidates_assigned_ix").on(t.assignedTo),
  index("candidates_agency_ix").on(t.agencyId),
  index("candidates_recruiter_ix").on(t.recruiterId),
  index("candidates_nat_ix").on(t.nationality),
]);
export const candidateProfessions = pgTable("candidate_professions", {
  candidateId: uuid("candidate_id").notNull().references(() => candidates.id),
  professionId: uuid("profession_id").notNull().references(() => professions.id),
}, (t) => [primaryKey({ columns: [t.candidateId, t.professionId] })]);
/** The answers of the Albanian I-Form that the candidate profile does not already hold. One row per candidate. */
export type IFormVisa = { country: string | null; issuedOn: string | null; expiresOn: string | null };
export type IFormChild = { lastName: string | null; firstName: string | null; birthDate: string | null; gender: "MALE" | "FEMALE" | null };
export const candidateIForms = pgTable("candidate_iforms", {
  candidateId: uuid("candidate_id").primaryKey().references(() => candidates.id),
  previousStays: text("previous_stays"),
  albaniaEntries: integer("albania_entries"),
  hadVisas: boolean("had_visas"),
  visaRefused: boolean("visa_refused"),
  refusalNote: text("refusal_note"),
  visas: jsonb("visas").$type<IFormVisa[]>().notNull().default([]),
  childrenInCare: boolean("children_in_care"),
  underageChildren: integer("underage_children"),
  kids: jsonb("kids").$type<IFormChild[]>().notNull().default([]),
  spouseFirstName: text("spouse_first_name"),
  spouseLastName: text("spouse_last_name"),
  spouseBirthDate: date("spouse_birth_date"),
  spouseBirthPlace: text("spouse_birth_place"),
  version: integer("version").notNull().default(1),
  updatedBy: uuid("updated_by").references((): AnyPgColumn => users.id),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

/* ---------- files ---------- */
export const documents = pgTable("documents", {
  id: id(),
  ownerType: text("owner_type", { enum: ["CANDIDATE", "APPLICATION", "EMPLOYER", "AGENCY", "SUPPLIER", "EXPENSE", "PAYMENT", "OBLIGATION", "AGREEMENT", "SETTINGS"] }).notNull(),
  ownerId: text("owner_id").notNull(),
  candidateId: uuid("candidate_id").references((): AnyPgColumn => candidates.id),
  applicationId: uuid("application_id").references((): AnyPgColumn => applications.id),
  category: text("category").notNull(),
  fileName: text("file_name").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  status: text("status", { enum: ["PENDING", "APPROVED", "REJECTED"] }).notNull().default("PENDING"),
  scanStatus: text("scan_status", { enum: ["CLEAN", "NOT_SCANNED"] }).notNull().default("NOT_SCANNED"),
  reviewNote: text("review_note"),
  reviewedBy: uuid("reviewed_by").references((): AnyPgColumn => users.id),
  reviewedAt: at("reviewed_at"),
  uploadedBy: uuid("uploaded_by").references((): AnyPgColumn => users.id),
  uploadedLabel: text("uploaded_label").notNull(),
  createdAt: createdAt(),
  removedAt: at("removed_at"),
  removedReason: text("removed_reason"),
}, (t) => [index("documents_owner_ix").on(t.ownerType, t.ownerId), index("documents_candidate_ix").on(t.candidateId), index("documents_sha_ix").on(t.sha256)]);

/* ---------- jobs and applications ---------- */
export const services = pgTable("services", {
  id: id(),
  name: text("name").notNull(),
  countryCode: text("country_code").notNull().references(() => countries.code),
  departmentId: uuid("department_id").references(() => departments.id),
  kind: text("kind", { enum: ["RECRUITMENT", "VISA", "TOURIST_VISA", "OTHER"] }).notNull().default("RECRUITMENT"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("services_name_uq").on(t.countryCode, sql`lower(${t.name})`)]);

export const jobs = pgTable("jobs", {
  id: id(),
  ref: text("ref").notNull().unique(),
  employerId: uuid("employer_id").notNull().references(() => employers.id),
  title: text("title").notNull(),
  professionId: uuid("profession_id").references(() => professions.id),
  workers: integer("workers").notNull().default(1),
  destination: text("destination").notNull().references(() => countries.code),
  location: text("location"),
  nationalities: text("nationalities").array().notNull().default(sql`'{}'`),
  gender: text("gender", { enum: ["MALE", "FEMALE"] }),
  salary: money("salary"),
  salaryCurrency: currencyEnum("salary_currency"),
  workingHours: text("working_hours"),
  overtime: text("overtime"),
  accommodation: boolean("accommodation").notNull().default(false),
  meals: boolean("meals").notNull().default(false),
  transport: boolean("transport").notNull().default(false),
  minExperience: integer("min_experience"),
  languages: text("languages").array().notNull().default(sql`'{}'`),
  qualifications: text("qualifications"),
  contractMonths: integer("contract_months"),
  startDate: date("start_date"),
  deadline: date("deadline"),
  description: text("description"),
  status: text("status", { enum: ["REQUESTED", "OPEN", "ON_HOLD", "FILLED", "CLOSED"] }).notNull().default("OPEN"),
  assignedTo: uuid("assigned_to").references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("jobs_employer_ix").on(t.employerId)]);

export const applications = pgTable("applications", {
  id: id(),
  ref: text("ref").notNull().unique(),
  candidateId: uuid("candidate_id").notNull().references(() => candidates.id),
  destination: text("destination").notNull().references(() => countries.code),
  serviceId: uuid("service_id").references(() => services.id),
  jobId: uuid("job_id").references(() => jobs.id),
  employerId: uuid("employer_id").references(() => employers.id),
  agencyId: uuid("agency_id").references(() => agencies.id),
  recruiterId: uuid("recruiter_id").references(() => recruiters.id),
  professionId: uuid("profession_id").references(() => professions.id),
  assignedTo: uuid("assigned_to").references(() => users.id),
  payer: text("payer", { enum: ["CANDIDATE", "AGENCY", "SPLIT"] }).notNull().default("CANDIDATE"),
  stage: text("stage").notNull().references(() => stages.code),
  resumeStage: text("resume_stage").references(() => stages.code),
  idempotencyKey: text("idempotency_key").unique(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [
  index("applications_candidate_ix").on(t.candidateId), index("applications_stage_ix").on(t.stage),
  index("applications_dest_ix").on(t.destination), index("applications_employer_ix").on(t.employerId),
  index("applications_agency_ix").on(t.agencyId), index("applications_recruiter_ix").on(t.recruiterId),
]);
export const stageHistory = pgTable("stage_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  applicationId: uuid("application_id").notNull().references(() => applications.id),
  fromStage: text("from_stage").references(() => stages.code),
  toStage: text("to_stage").notNull().references(() => stages.code),
  at: at("at").notNull().defaultNow(),
  byUser: uuid("by_user").references(() => users.id),
  byLabel: text("by_label").notNull(),
  note: text("note"),
}, (t) => [index("stage_history_app_ix").on(t.applicationId, t.at)]);

export const interviews = pgTable("interviews", {
  id: id(),
  applicationId: uuid("application_id").notNull().references(() => applications.id),
  startsAt: at("starts_at"),
  mode: text("mode", { enum: ["VIDEO", "PHONE", "IN_PERSON"] }).notNull().default("VIDEO"),
  location: text("location"),
  status: text("status", { enum: ["REQUESTED", "SCHEDULED", "PASSED", "FAILED", "CANCELLED"] }).notNull().default("SCHEDULED"),
  note: text("note"),
  /** How many times the date or time was moved. */
  rescheduled: integer("rescheduled").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("interviews_app_ix").on(t.applicationId), index("interviews_starts_ix").on(t.startsAt)]);
/** Contract, work permit, embassy, visa and travel steps of one application. */
export const procedures = pgTable("procedures", {
  id: id(),
  applicationId: uuid("application_id").notNull().references(() => applications.id),
  kind: text("kind", { enum: ["CONTRACT", "WORK_PERMIT", "EMBASSY", "VISA", "TRAVEL"] }).notNull(),
  status: text("status", { enum: ["PREPARING", "SUBMITTED", "APPROVED", "REJECTED", "DONE"] }).notNull().default("PREPARING"),
  reference: text("reference"),
  happensOn: date("happens_on"),
  expiresOn: date("expires_on"),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("procedures_app_ix").on(t.applicationId)]);

/* ---------- employer sharing ---------- */
export const shareLinks = pgTable("share_links", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  tokenEnc: text("token_enc").notNull(),
  title: text("title").notNull(),
  employerId: uuid("employer_id").notNull().references(() => employers.id),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  jobId: uuid("job_id").references(() => jobs.id),
  destination: text("destination").references(() => countries.code),
  professionId: uuid("profession_id").references(() => professions.id),
  message: text("message"),
  passwordHash: text("password_hash"),
  requireOtp: boolean("require_otp").notNull().default(false),
  allowDownload: boolean("allow_download").notNull().default(false),
  expiresAt: at("expires_at").notNull(),
  revokedAt: at("revoked_at"),
  revokedBy: uuid("revoked_by").references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("share_links_employer_ix").on(t.employerId)]);
export const shareLinkCandidates = pgTable("share_link_candidates", {
  linkId: uuid("link_id").notNull().references(() => shareLinks.id),
  candidateId: uuid("candidate_id").notNull().references(() => candidates.id),
  applicationId: uuid("application_id").references(() => applications.id),
  sort: integer("sort").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.linkId, t.candidateId] })]);
export const shareSessions = pgTable("share_sessions", {
  id: id(),
  linkId: uuid("link_id").notNull().references(() => shareLinks.id),
  tokenHash: text("token_hash").notNull().unique(),
  otpHash: text("otp_hash"),
  otpAttempts: integer("otp_attempts").notNull().default(0),
  verified: boolean("verified").notNull().default(false),
  createdAt: createdAt(),
  expiresAt: at("expires_at").notNull(),
});
export const shareEvents = pgTable("share_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  linkId: uuid("link_id").notNull().references(() => shareLinks.id),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  kind: text("kind", { enum: ["CREATED", "EMAILED", "OPENED", "VIDEO_PLAYED", "DECISION", "REVOKED"] }).notNull(),
  detail: text("detail"),
  at: at("at").notNull().defaultNow(),
}, (t) => [index("share_events_link_ix").on(t.linkId, t.at)]);
export const employerReviews = pgTable("employer_reviews", {
  id: id(),
  linkId: uuid("link_id").notNull().references(() => shareLinks.id),
  candidateId: uuid("candidate_id").notNull().references(() => candidates.id),
  applicationId: uuid("application_id").references(() => applications.id),
  employerId: uuid("employer_id").notNull().references(() => employers.id),
  jobId: uuid("job_id").references(() => jobs.id),
  decision: text("decision", { enum: ["APPROVED", "REJECTED", "SHORTLISTED", "INTERVIEW", "MORE_INFO", "COMMENT"] }).notNull(),
  comment: text("comment"),
  reviewerName: text("reviewer_name").notNull(),
  reviewerEmail: text("reviewer_email"),
  at: at("at").notNull().defaultNow(),
  handledBy: uuid("handled_by").references(() => users.id),
  handledAt: at("handled_at"),
}, (t) => [index("employer_reviews_cand_ix").on(t.candidateId), index("employer_reviews_open_ix").on(t.handledAt)]);

/* ---------- commercial terms ---------- */
export const agreements = pgTable("agreements", {
  id: id(),
  ref: text("ref").notNull().unique(),
  partyType: partyEnum("party_type").notNull(),
  partyId: uuid("party_id").notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: ["DRAFT", "ACTIVE", "ENDED"] }).notNull().default("ACTIVE"),
  expectedCandidates: integer("expected_candidates"),
  startsOn: date("starts_on"),
  endsOn: date("ends_on"),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("agreements_party_ix").on(t.partyType, t.partyId)]);
/**
 * A price with a start date. Never edited: a new price is a new row, so older applications keep theirs.
 * party_id null = the default price for that kind of party. FREE is explicit and different from "no price".
 */
export const priceTerms = pgTable("price_terms", {
  id: id(),
  serviceId: uuid("service_id").references(() => services.id),
  partyType: partyEnum("party_type").notNull(),
  partyId: uuid("party_id"),
  agreementId: uuid("agreement_id").references(() => agreements.id),
  mode: text("mode", { enum: ["PAID", "FREE"] }).notNull().default("PAID"),
  amount: money("amount").notNull(),
  currency: currencyEnum("currency").notNull(),
  advance: money("advance").notNull().default("0"),
  /** null = due when the application is created; otherwise the stage that makes it due. */
  accrualStage: text("accrual_stage").references(() => stages.code),
  effectiveFrom: date("effective_from").notNull().default(sql`current_date`),
  endedAt: at("ended_at"),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("price_terms_lookup_ix").on(t.partyType, t.partyId, t.serviceId, t.effectiveFrom)]);

/* ---------- THE financial source of truth ---------- */
/** What is owed. IN = owed to us, OUT = owed by us. Balances are always computed, never stored. */
export const obligations = pgTable("obligations", {
  id: id(),
  ref: text("ref").notNull().unique(),
  direction: text("direction", { enum: ["IN", "OUT"] }).notNull(),
  category: text("category", { enum: ["SERVICE", "EMPLOYER_FEE", "OTHER_INCOME", "RECRUITMENT_COST", "EXPENSE", "SALARY"] }).notNull(),
  partyType: partyEnum("party_type").notNull(),
  partyId: uuid("party_id"),
  partyLabel: text("party_label"),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  applicationId: uuid("application_id").references(() => applications.id),
  description: text("description").notNull(),
  mode: text("mode", { enum: ["PAID", "FREE"] }).notNull().default("PAID"),
  agreedAmount: money("agreed_amount").notNull(),
  currency: currencyEnum("currency").notNull(),
  advanceDue: money("advance_due").notNull().default("0"),
  dueOn: date("due_on"),
  accrualStage: text("accrual_stage").references(() => stages.code),
  /** The day it became really owed / earned. null = agreed, not yet due. */
  recognisedOn: date("recognised_on"),
  status: text("status", { enum: ["ACTIVE", "CANCELLED"] }).notNull().default("ACTIVE"),
  termId: uuid("term_id").references(() => priceTerms.id),
  overrideReason: text("override_reason"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  cancelledAt: at("cancelled_at"),
  cancelReason: text("cancel_reason"),
}, (t) => [
  uniqueIndex("obligations_once_uq").on(t.applicationId, t.category, t.partyType, t.partyId).where(sql`status = 'ACTIVE' and application_id is not null and category in ('SERVICE','EMPLOYER_FEE','RECRUITMENT_COST')`),
  index("obligations_party_ix").on(t.partyType, t.partyId), index("obligations_candidate_ix").on(t.candidateId),
  index("obligations_rec_ix").on(t.recognisedOn),
]);
/** A correction never rewrites the agreed amount; it is added with its reason. */
export const obligationAdjustments = pgTable("obligation_adjustments", {
  id: id(),
  obligationId: uuid("obligation_id").notNull().references(() => obligations.id),
  delta: money("delta").notNull(),
  reason: text("reason").notNull(),
  effectiveOn: date("effective_on").notNull().default(sql`current_date`),
  /** ADDITIONAL: a new amount agreed later, on top of the original price. CORRECTION: anything else (a fix, a cancellation, a credit note). */
  kind: text("kind", { enum: ["CORRECTION", "ADDITIONAL"] }).notNull().default("CORRECTION"),
  /** Set on the row that takes back an earlier additional amount. Nothing is ever deleted. */
  reverses: uuid("reverses").references((): AnyPgColumn => obligationAdjustments.id),
  /** One click, one record: a repeated form sends the same key. */
  idempotencyKey: text("idempotency_key"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("adjustments_ob_ix").on(t.obligationId), uniqueIndex("adjustments_key_uq").on(t.idempotencyKey), uniqueIndex("adjustments_reverses_uq").on(t.reverses)]);

export const accounts = pgTable("accounts", {
  id: id(), name: text("name").notNull().unique(), kind: text("kind", { enum: ["CASH", "BANK", "CARD"] }).notNull(),
  currency: currencyEnum("currency").notNull(), active: boolean("active").notNull().default(true),
});
/** Money that moved (or is claimed to have moved, while PENDING). */
export const payments = pgTable("payments", {
  id: id(),
  number: text("number").notNull().unique(),
  receiptNo: text("receipt_no").unique(),
  direction: text("direction", { enum: ["IN", "OUT"] }).notNull(),
  kind: text("kind", { enum: ["PAYMENT", "REFUND"] }).notNull().default("PAYMENT"),
  partyType: partyEnum("party_type").notNull(),
  partyId: uuid("party_id"),
  partyLabel: text("party_label"),
  amount: money("amount").notNull(),
  currency: currencyEnum("currency").notNull(),
  method: text("method", { enum: ["CASH", "BANK_TRANSFER", "CARD", "OTHER"] }).notNull(),
  accountId: uuid("account_id").notNull().references(() => accounts.id),
  paidOn: date("paid_on").notNull(),
  bankRef: text("bank_ref"),
  note: text("note"),
  /** A company can pay for one named candidate: this money is kept for that person and may pay what the person owes. */
  forCandidateId: uuid("for_candidate_id").references(() => candidates.id),
  /** Marked as the agreed advance. Only a label: the money counts once, like any other payment. */
  isAdvance: boolean("is_advance").notNull().default(false),
  /** What the person paid it as: the advance, an installment or an additional payment. Only a label: the money counts once. */
  payType: text("pay_type", { enum: ["ADVANCE", "INSTALLMENT", "ADDITIONAL"] }),
  /** A corrected payment: the payment it replaces, which was reversed or rejected in the same step. */
  replaces: uuid("replaces").references((): AnyPgColumn => payments.id),
  /** Set when an unused advance is given back. */
  refundOf: uuid("refund_of").references((): AnyPgColumn => payments.id),
  status: text("status", { enum: ["PENDING", "CONFIRMED", "REJECTED", "REVERSED"] }).notNull().default("PENDING"),
  evidenceDocId: uuid("evidence_doc_id").references(() => documents.id),
  collectedBy: uuid("collected_by").references(() => users.id),
  enteredBy: uuid("entered_by").references(() => users.id),
  confirmedBy: uuid("confirmed_by").references(() => users.id),
  confirmedAt: at("confirmed_at"),
  closedBy: uuid("closed_by").references(() => users.id),
  closedAt: at("closed_at"),
  closeReason: text("close_reason"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: createdAt(),
}, (t) => [index("payments_day_ix").on(t.status, t.paidOn), index("payments_party_ix").on(t.partyType, t.partyId), index("payments_for_ix").on(t.forCandidateId), index("payments_refund_ix").on(t.refundOf)]);
export const allocations = pgTable("allocations", {
  id: id(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  obligationId: uuid("obligation_id").notNull().references(() => obligations.id),
  amount: money("amount").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("allocations_pair_uq").on(t.paymentId, t.obligationId), index("allocations_ob_ix").on(t.obligationId)]);

/** When an agreed amount is paid in parts. Only dates and parts: the total always equals the agreed amount. A changed plan is a new set of rows. */
export const installments = pgTable("installments", {
  id: id(),
  obligationId: uuid("obligation_id").notNull().references(() => obligations.id),
  no: integer("no").notNull(),
  dueOn: date("due_on").notNull(),
  amount: money("amount").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  replacedAt: at("replaced_at"),
}, (t) => [uniqueIndex("installments_live_uq").on(t.obligationId, t.no).where(sql`replaced_at is null`), index("installments_due_ix").on(t.dueOn)]);

export const invoices = pgTable("invoices", {
  id: id(),
  number: text("number").unique(),
  type: text("type", { enum: ["INVOICE", "CREDIT_NOTE", "ADVANCE"] }).notNull().default("INVOICE"),
  status: text("status", { enum: ["DRAFT", "ISSUED", "CANCELLED", "DISCARDED"] }).notNull().default("DRAFT"),
  partyType: partyEnum("party_type").notNull(),
  partyId: uuid("party_id").notNull(),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  currency: currencyEnum("currency").notNull(),
  issueDate: date("issue_date"),
  dueDate: date("due_date"),
  notes: text("notes"),
  /** Company, customer and tax details frozen at the moment of issue. */
  snapshot: jsonb("snapshot").$type<InvoiceSnapshot>(),
  creditsInvoiceId: uuid("credits_invoice_id").references((): AnyPgColumn => invoices.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  issuedBy: uuid("issued_by").references(() => users.id),
  issuedAt: at("issued_at"),
  cancelledAt: at("cancelled_at"),
  cancelReason: text("cancel_reason"),
}, (t) => [index("invoices_party_ix").on(t.partyType, t.partyId)]);
export type InvoiceSnapshot = {
  company: { name: string; address: string; email: string; phone: string; website: string; taxId: string };
  party: { name: string; ref: string; address: string; email: string; phone: string };
  tax: { label: string; rate: string } | null;
  issuedBy: string;
};
export const invoiceLines = pgTable("invoice_lines", {
  id: id(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
  obligationId: uuid("obligation_id").notNull().references(() => obligations.id),
  description: text("description").notNull(),
  amount: money("amount").notNull(),
  sort: integer("sort").notNull().default(0),
}, (t) => [index("invoice_lines_inv_ix").on(t.invoiceId), index("invoice_lines_ob_ix").on(t.obligationId)]);

export const expenseCategories = pgTable("expense_categories", { id: id(), name: text("name").notNull().unique(), active: boolean("active").notNull().default(true) });
export const expenses = pgTable("expenses", {
  id: id(),
  ref: text("ref").notNull().unique(),
  categoryId: uuid("category_id").notNull().references(() => expenseCategories.id),
  description: text("description").notNull(),
  vendor: text("vendor"),
  amount: money("amount").notNull(),
  currency: currencyEnum("currency").notNull(),
  incurredOn: date("incurred_on").notNull(),
  applicationId: uuid("application_id").references(() => applications.id),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  recruiterId: uuid("recruiter_id").references(() => recruiters.id),
  status: text("status", { enum: ["PENDING", "APPROVED", "REJECTED"] }).notNull().default("PENDING"),
  obligationId: uuid("obligation_id").references(() => obligations.id),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  decisionNote: text("decision_note"),
});
export const payrollRuns = pgTable("payroll_runs", {
  id: id(), month: text("month").notNull().unique(), status: text("status", { enum: ["DRAFT", "APPROVED"] }).notNull().default("DRAFT"),
  createdBy: uuid("created_by").references(() => users.id), createdAt: createdAt(), approvedBy: uuid("approved_by").references(() => users.id), approvedAt: at("approved_at"),
});
export const payrollItems = pgTable("payroll_items", {
  id: id(),
  runId: uuid("run_id").notNull().references(() => payrollRuns.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  currency: currencyEnum("currency").notNull(),
  base: money("base").notNull(),
  commission: money("commission").notNull().default("0"),
  bonus: money("bonus").notNull().default("0"),
  deduction: money("deduction").notNull().default("0"),
  deductionReason: text("deduction_reason"),
  obligationId: uuid("obligation_id").references(() => obligations.id),
}, (t) => [uniqueIndex("payroll_items_uq").on(t.runId, t.userId)]);
export const exchangeRates = pgTable("exchange_rates", {
  id: id(), base: currencyEnum("base").notNull(), quote: currencyEnum("quote").notNull(), rate: numeric("rate", { precision: 18, scale: 8 }).notNull(),
  onDate: date("on_date").notNull(), source: text("source").notNull(), createdBy: uuid("created_by").references(() => users.id), createdAt: createdAt(),
}, (t) => [uniqueIndex("exchange_rates_uq").on(t.base, t.quote, t.onDate)]);

/* ---------- daily work ---------- */
export const tasks = pgTable("tasks", {
  id: id(),
  title: text("title").notNull(),
  detail: text("detail"),
  dueAt: at("due_at"),
  kind: text("kind", { enum: ["TASK", "APPOINTMENT", "FOLLOW_UP"] }).notNull().default("TASK"),
  priority: text("priority", { enum: ["LOW", "NORMAL", "HIGH"] }).notNull().default("NORMAL"),
  status: text("status", { enum: ["OPEN", "DONE", "CANCELLED"] }).notNull().default("OPEN"),
  assignedTo: uuid("assigned_to").references(() => users.id),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  applicationId: uuid("application_id").references(() => applications.id),
  employerId: uuid("employer_id").references(() => employers.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  doneAt: at("done_at"),
}, (t) => [index("tasks_assigned_ix").on(t.assignedTo, t.status, t.dueAt)]);
export const notifications = pgTable("notifications", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), title: text("title").notNull(),
  vars: jsonb("vars").$type<Record<string, string>>(), href: text("href"), readAt: at("read_at"), createdAt: createdAt(),
}, (t) => [index("notifications_user_ix").on(t.userId, t.readAt)]);
export const attendance = pgTable("attendance", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id), day: date("day").notNull(), inAt: at("in_at").notNull(), outAt: at("out_at"), note: text("note"),
}, (t) => [uniqueIndex("attendance_uq").on(t.userId, t.day)]);

/* ---------- communication ---------- */
export const emailTemplates = pgTable("email_templates", {
  id: id(), name: text("name").notNull().unique(),
  content: jsonb("content").$type<Partial<Record<"en" | "ar" | "fr" | "sq", { subject: string; body: string }>>>().notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});
export const campaigns = pgTable("campaigns", {
  id: id(),
  name: text("name").notNull(),
  content: jsonb("content").$type<Partial<Record<"en" | "ar" | "fr" | "sq", { subject: string; body: string }>>>().notNull(),
  filter: jsonb("filter").$type<Record<string, unknown>>().notNull(),
  status: text("status", { enum: ["DRAFT", "SENDING", "SENT", "CANCELLED"] }).notNull().default("DRAFT"),
  testedAt: at("tested_at"),
  confirmedBy: uuid("confirmed_by").references(() => users.id),
  confirmedAt: at("confirmed_at"),
  confirmedCount: integer("confirmed_count"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});
/** A personal link the candidate opens to upload missing files, without an account. Only the hash of the token is kept. */
/** A report somebody built and kept: the module, the filters, the columns, the sorting and the grouping. Never the data itself. */
export const savedReports = pgTable("saved_reports", {
  id: id(),
  name: text("name").notNull(),
  module: text("module").notNull(),
  params: jsonb("params").$type<Record<string, string>>().notNull(),
  /** Seen by every staff member who may open the module, or only by the person who saved it. */
  shared: boolean("shared").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  removedAt: at("removed_at"),
}, (t) => [index("saved_reports_by_ix").on(t.createdBy)]);
export const uploadRequests = pgTable("upload_requests", {
  id: id(),
  candidateId: uuid("candidate_id").notNull().references(() => candidates.id),
  tokenHash: text("token_hash").notNull().unique(),
  categories: text("categories").array().notNull(),
  channel: text("channel", { enum: ["EMAIL", "WHATSAPP"] }).notNull(),
  locale: text("locale", { enum: ["en", "ar", "fr", "sq"] }).notNull().default("en"),
  note: text("note"),
  uploads: integer("uploads").notNull().default(0),
  createdBy: uuid("created_by").references((): AnyPgColumn => users.id),
  createdAt: createdAt(),
  expiresAt: at("expires_at").notNull(),
  revokedAt: at("revoked_at"),
}, (t) => [index("upload_requests_candidate_ix").on(t.candidateId)]);
export type UploadRequest = typeof uploadRequests.$inferSelect;

export const communications = pgTable("communications", {
  id: id(),
  channel: text("channel", { enum: ["EMAIL", "PHONE", "WHATSAPP", "NOTE"] }).notNull(),
  direction: text("direction", { enum: ["OUT", "IN", "INTERNAL"] }).notNull(),
  candidateId: uuid("candidate_id").references(() => candidates.id),
  employerId: uuid("employer_id").references(() => employers.id),
  agencyId: uuid("agency_id").references(() => agencies.id),
  recruiterId: uuid("recruiter_id").references(() => recruiters.id),
  campaignId: uuid("campaign_id").references(() => campaigns.id),
  toAddress: text("to_address"),
  subject: text("subject"),
  body: text("body"),
  status: text("status", { enum: ["LOGGED", "QUEUED", "SENT", "FAILED", "BOUNCED", "SKIPPED"] }).notNull().default("LOGGED"),
  error: text("error"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  sentAt: at("sent_at"),
}, (t) => [
  uniqueIndex("communications_campaign_uq").on(t.campaignId, t.candidateId).where(sql`campaign_id is not null`),
  index("communications_candidate_ix").on(t.candidateId),
]);

/* ---------- AI and MCP ---------- */
export const aiUsage = pgTable("ai_usage", {
  id: id(), userId: uuid("user_id").references(() => users.id), provider: text("provider").notNull(), model: text("model").notNull(), purpose: text("purpose").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0), outputTokens: integer("output_tokens").notNull().default(0), ok: boolean("ok").notNull(), error: text("error"), ms: integer("ms").notNull(), createdAt: createdAt(),
}, (t) => [index("ai_usage_at_ix").on(t.createdAt)]);
export const toolLogs = pgTable("tool_logs", {
  id: id(), userId: uuid("user_id").references(() => users.id), source: text("source", { enum: ["ASSISTANT", "MCP"] }).notNull(), tool: text("tool").notNull(),
  input: jsonb("input"), ok: boolean("ok").notNull(), error: text("error"), createdAt: createdAt(),
}, (t) => [index("tool_logs_at_ix").on(t.createdAt)]);
export const apiTokens = pgTable("api_tokens", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id), name: text("name").notNull(), tokenHash: text("token_hash").notNull().unique(),
  tools: text("tools").array().notNull().default(sql`'{}'`), lastUsedAt: at("last_used_at"), expiresAt: at("expires_at").notNull(), revokedAt: at("revoked_at"), createdAt: createdAt(),
});
/** Anything important the assistant wants to do waits here until a person presses Confirm. */
export const pendingActions = pgTable("pending_actions", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id), tool: text("tool").notNull(), input: jsonb("input").$type<Record<string, unknown>>().notNull(), summary: text("summary").notNull(),
  status: text("status", { enum: ["WAITING", "DONE", "CANCELLED", "FAILED"] }).notNull().default("WAITING"), result: text("result"), expiresAt: at("expires_at").notNull(), createdAt: createdAt(),
});
