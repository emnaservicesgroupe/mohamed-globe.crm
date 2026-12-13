export const PERMISSIONS = {
  "candidates.view_all": "See every candidate (otherwise only assigned ones)",
  "candidates.edit": "Add and edit candidates",
  "candidates.archive": "Archive and restore candidates",
  "documents.private": "Open private documents (passports, certificates)",
  "documents.upload": "Upload documents, photos and videos",
  "documents.review": "Approve or reject documents and videos",
  "applications.edit": "Create applications and change their stage",
  "partners.view": "See employers, agencies and recruitment companies",
  "partners.edit": "Add and edit employers, agencies and recruitment companies",
  "jobs.edit": "Add and edit jobs",
  "sharing.manage": "Share candidates with employers and handle their answers",
  "finance.view": "See company finance",
  "finance.costs": "See purchase prices and profit",
  "finance.price": "Set and change prices",
  "finance.record": "Record money received or paid (waits for confirmation)",
  "finance.confirm": "Confirm, reject and reverse payments",
  "finance.invoice": "Create and issue invoices",
  "finance.adjust": "Correct or cancel an agreed amount",
  "expenses.create": "Enter expenses",
  "expenses.approve": "Approve expenses",
  "payroll.manage": "Manage salaries and payroll",
  "reports.view": "See company reports",
  "data.export": "Export lists and reports",
  "comms.send": "Send e-mails and log contacts",
  "campaigns.manage": "Prepare and send e-mail campaigns",
  "staff.manage": "Manage staff, roles and permissions",
  "settings.manage": "Change company settings",
  "ai.use": "Use the AI assistant",
  "audit.view": "See the activity log",
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLES = ["SUPER_ADMIN", "ADMIN_MANAGER", "ACCOUNTING", "COMMERCIAL_MANAGER", "HR_MANAGER", "RECRUITER", "RECEPTION", "AGENCY_USER", "EMPLOYER_USER", "CANDIDATE_USER"] as const;
export type Role = (typeof ROLES)[number];
export const STAFF_ROLES: Role[] = ["SUPER_ADMIN", "ADMIN_MANAGER", "ACCOUNTING", "COMMERCIAL_MANAGER", "HR_MANAGER", "RECRUITER", "RECEPTION"];
export const isStaff = (r: Role) => STAFF_ROLES.includes(r);

/** Starting permissions. The Super Admin always has everything; prices belong to the Super Admin only. */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  ADMIN_MANAGER: ALL_PERMISSIONS.filter((p) => !["finance.price", "settings.manage", "staff.manage"].includes(p)),
  ACCOUNTING: ["candidates.view_all", "partners.view", "finance.view", "finance.costs", "finance.record", "finance.confirm", "finance.invoice", "finance.adjust", "expenses.create", "expenses.approve", "payroll.manage", "reports.view", "data.export", "documents.upload", "ai.use"],
  COMMERCIAL_MANAGER: ["candidates.view_all", "candidates.edit", "documents.upload", "documents.review", "applications.edit", "partners.view", "partners.edit", "jobs.edit", "sharing.manage", "reports.view", "comms.send", "campaigns.manage", "ai.use", "expenses.create"],
  HR_MANAGER: ["candidates.view_all", "candidates.edit", "documents.private", "documents.upload", "documents.review", "applications.edit", "partners.view", "jobs.edit", "payroll.manage", "reports.view", "comms.send", "ai.use", "expenses.create"],
  RECRUITER: ["candidates.edit", "documents.private", "documents.upload", "applications.edit", "partners.view", "finance.record", "comms.send", "ai.use", "expenses.create"],
  RECEPTION: ["candidates.edit", "documents.upload", "partners.view", "finance.record"],
  AGENCY_USER: [],
  EMPLOYER_USER: [],
  CANDIDATE_USER: [],
};
