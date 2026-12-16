/** English words for every code kept in the database. The screens translate them. */
export const ROLE: Record<string, string> = { SUPER_ADMIN: "Super Admin", ADMIN_MANAGER: "Admin manager", ACCOUNTING: "Accounting", COMMERCIAL_MANAGER: "Commercial manager", HR_MANAGER: "HR manager", RECRUITER: "Recruiter", RECEPTION: "Reception", AGENCY_USER: "Agency account", EMPLOYER_USER: "Employer account", CANDIDATE_USER: "Candidate account" };
export const GENDER: Record<string, string> = { MALE: "Male", FEMALE: "Female" };
export const MARITAL: Record<string, string> = { SINGLE: "Single", MARRIED: "Married", DIVORCED: "Divorced", WIDOWED: "Widowed" };
export const AVAIL: Record<string, string> = { IMMEDIATE: "Available now", WITHIN_MONTH: "Within a month", LATER: "Later", NOT_AVAILABLE: "Not available" };
export const SOURCE: Record<string, string> = { DIRECT: "Direct", AGENCY: "Agency", RECRUITMENT_COMPANY: "Recruitment company", WEBSITE: "Website", STAFF: "Employee", OTHER: "Other" };
export const LEVEL: Record<string, string> = { BASIC: "Basic", GOOD: "Good", FLUENT: "Fluent", NATIVE: "Native" };
/** What a payment was paid as. Only a label: the money counts once. */
export const PAY_TYPE_OPTS = [{ v: "ADVANCE", l: "Advance" }, { v: "INSTALLMENT", l: "Installment" }, { v: "ADDITIONAL", l: "Additional payment" }];
export const METHOD: Record<string, string> = { CASH: "Cash", BANK_TRANSFER: "Bank transfer", CARD: "Card", OTHER: "Other" };
export const PAY_STATUS: Record<string, string> = { UNPAID: "Unpaid", PARTIAL: "Partially paid", PAID: "Paid in full", OVERPAID: "Overpaid / credit", FREE: "No charge", CANCELLED: "Cancelled" };
export const MONEY_STATUS: Record<string, string> = { PENDING: "Waiting for confirmation", CONFIRMED: "Confirmed", REJECTED: "Rejected", REVERSED: "Reversed" };
export const PARTY: Record<string, string> = { CANDIDATE: "Candidate", AGENCY: "Agency", SUPPLIER: "Recruitment company", EMPLOYER: "Employer", STAFF: "Employee", VENDOR: "Vendor" };
export const PLAN_PARTY: Record<string, string> = { candidate: "Candidate", agency: "Agency", supplier: "Recruitment company", employer: "Employer" };
export const CATEGORY: Record<string, string> = { SERVICE: "Service", EMPLOYER_FEE: "Employer fee", OTHER_INCOME: "Other income", RECRUITMENT_COST: "Recruitment cost", EXPENSE: "Expense", SALARY: "Salary" };
export const PAYER: Record<string, string> = { CANDIDATE: "The candidate pays", AGENCY: "The agency pays", SPLIT: "Both pay a part" };
export const DECISION: Record<string, string> = { APPROVED: "Approved", REJECTED: "Rejected", SHORTLISTED: "Shortlisted", INTERVIEW: "Wants an interview", MORE_INFO: "Needs more information", COMMENT: "Comment" };
export const DOC_STATUS: Record<string, string> = { PENDING: "Waiting for review", APPROVED: "Approved", REJECTED: "Rejected" };
export const BIZ_STATUS: Record<string, string> = { PROSPECT: "Prospect", ACTIVE: "Active", ARCHIVED: "Archived" };
export const JOB_STATUS: Record<string, string> = { REQUESTED: "Requested", OPEN: "Open", ON_HOLD: "On Hold", FILLED: "Filled", CLOSED: "Closed" };
export const INV_STATUS: Record<string, string> = { DRAFT: "Draft", ISSUED: "Issued", CANCELLED: "Cancelled", DISCARDED: "Discarded" };
export const LINK_STATE: Record<string, string> = { ACTIVE: "Active", EXPIRED: "Expired", REVOKED: "Stopped" };
export const SHARE_EVENT: Record<string, string> = { CREATED: "Link created", EMAILED: "Sent by e-mail", OPENED: "Opened by the employer", VIDEO_PLAYED: "Video played", DECISION: "Decision", REVOKED: "Link stopped" };
export const INT_STATUS: Record<string, string> = { REQUESTED: "Requested", SCHEDULED: "Scheduled", PASSED: "Passed", FAILED: "Failed", CANCELLED: "Cancelled" };
export const INT_MODE: Record<string, string> = { VIDEO: "Video call", PHONE: "Phone", IN_PERSON: "In person" };
export const PROC: Record<string, string> = { CONTRACT: "Contract", WORK_PERMIT: "Work permit", EMBASSY: "Embassy", VISA: "Visa", TRAVEL: "Travel" };
export const PROC_STATUS: Record<string, string> = { PREPARING: "Preparing", SUBMITTED: "Submitted", APPROVED: "Approved", REJECTED: "Rejected", DONE: "Done" };
export const TASK_KIND: Record<string, string> = { TASK: "Task", APPOINTMENT: "Appointment", FOLLOW_UP: "Follow-up" };
export const PRIORITY: Record<string, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High" };
export const CHANNEL: Record<string, string> = { EMAIL: "E-mail", PHONE: "Phone", WHATSAPP: "WhatsApp", NOTE: "Note" };
export const MAIL_STATUS: Record<string, string> = { LOGGED: "Written down", QUEUED: "Waiting", SENT: "Sent", FAILED: "Failed", BOUNCED: "Returned", SKIPPED: "Not sent" };
export const CAMP_STATUS: Record<string, string> = { DRAFT: "Draft", SENDING: "Sending", SENT: "Finished", CANCELLED: "Cancelled" };
export const SERVICE_KIND: Record<string, string> = { RECRUITMENT: "Recruitment", VISA: "Work visa", TOURIST_VISA: "Tourist visa", OTHER: "Other" };
export const LOCALE_NAME: Record<string, string> = { en: "English", ar: "العربية", fr: "Français", sq: "Shqip" };
export const LANGS = ["en", "ar", "fr", "it", "de", "es", "sq", "pt", "tr", "el", "ru", "uk", "ro", "hr", "sr", "pl", "hi", "bn", "ne", "ur", "tl", "id", "vi", "sw", "am", "fa"];
export type Tone = "green" | "blue" | "amber" | "red" | "grey" | "gold";
export const TONE: Record<string, Tone> = {
  PAID: "green", PARTIAL: "amber", UNPAID: "red", OVERPAID: "blue", FREE: "grey", CANCELLED: "grey", PENDING: "amber", CONFIRMED: "green", REJECTED: "red", REVERSED: "grey", APPROVED: "green", SHORTLISTED: "blue", INTERVIEW: "blue", MORE_INFO: "amber", COMMENT: "grey",
  ACTIVE: "green", PROSPECT: "blue", ARCHIVED: "grey", DRAFT: "amber", ISSUED: "green", DISCARDED: "grey", OPEN: "green", REQUESTED: "amber", ON_HOLD: "amber", FILLED: "blue", CLOSED: "grey", EXPIRED: "grey", REVOKED: "red", SCHEDULED: "blue", PASSED: "green", FAILED: "red", PREPARING: "amber", SUBMITTED: "blue", DONE: "green",
  SENT: "green", QUEUED: "amber", LOGGED: "grey", SKIPPED: "grey", BOUNCED: "red", SENDING: "blue", HIGH: "red", NORMAL: "grey", LOW: "grey", DISABLED: "grey", COMPLETED: "green", MISSING_INFO: "red",
};
/** Shown instead of a passport number to staff who may not open private documents. Sent back unchanged, it keeps the stored number. */
export const HIDDEN = "••••••";
