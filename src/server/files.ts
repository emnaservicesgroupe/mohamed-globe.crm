import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, s, type Q } from "@/db";
import { AppError, audit, can, forbidden, need, needAny, notFound, one, randomToken, sha256, type Ctx } from "./core";
import { candidateInScope } from "./scope";

/** Private folder, outside /public: nothing here has a web address. Every read goes through a permission check. */
export const FILES_DIR = path.resolve(/* turbopackIgnore: true */ process.env.FILES_DIR ?? "data/files");
const MB = 1024 * 1024;

export const DOC_CATEGORIES = {
  PHOTO: { label: "Candidate photo", private: false, kind: "image" },
  PASSPORT: { label: "Passport", private: true, kind: "doc" },
  BIRTH_CERTIFICATE: { label: "Birth certificate", private: true, kind: "doc" },
  CV: { label: "CV", private: true, kind: "doc" },
  WORK_CERTIFICATE: { label: "Work certificate", private: true, kind: "doc" },
  EDUCATION_CERTIFICATE: { label: "Education certificate", private: true, kind: "doc" },
  PASSPORT_PHOTO: { label: "Passport-size photo", private: true, kind: "image" },
  INTRO_VIDEO: { label: "Introduction video", private: false, kind: "video" },
  WORK_VIDEO: { label: "Work video", private: false, kind: "video" },
  CONTRACT: { label: "Employment contract", private: true, kind: "doc" },
  WORK_PERMIT: { label: "Work permit", private: true, kind: "doc" },
  VISA_APPLICATION: { label: "Visa application", private: true, kind: "doc" },
  VISA: { label: "Visa document", private: true, kind: "doc" },
  OLD_VISA: { label: "Previous visa copy", private: true, kind: "doc" },
  EMBASSY: { label: "Embassy appointment", private: true, kind: "doc" },
  POLICE_RECORD: { label: "Police record", private: true, kind: "doc" },
  TRAVEL_TICKET: { label: "Travel ticket", private: true, kind: "doc" },
  LOGO: { label: "Company logo", private: false, kind: "image" },
  AGREEMENT: { label: "Agreement", private: true, kind: "doc" },
  PURCHASE_INVOICE: { label: "Purchase invoice", private: true, kind: "doc" },
  PAYMENT_EVIDENCE: { label: "Payment evidence", private: true, kind: "doc" },
  OTHER: { label: "Other document", private: true, kind: "doc" },
} as const;
export type DocCategory = keyof typeof DOC_CATEGORIES;
export const VIDEO_CATEGORIES: DocCategory[] = ["INTRO_VIDEO", "WORK_VIDEO"];
/** The papers of the procedure, in the order they usually arrive. */
export const PROCEDURE_DOCS: DocCategory[] = ["CONTRACT", "WORK_PERMIT", "VISA_APPLICATION", "EMBASSY", "VISA", "TRAVEL_TICKET"];
/** What a candidate may be asked to send through a personal link. Never company papers. */
export const ASKABLE_DOCS: DocCategory[] = ["PHOTO", "PASSPORT", "CV", "BIRTH_CERTIFICATE", "WORK_CERTIFICATE", "EDUCATION_CERTIFICATE", "PASSPORT_PHOTO", "POLICE_RECORD", "OLD_VISA", "INTRO_VIDEO", "WORK_VIDEO", "OTHER"];
/** The only files an employer can ever receive, whatever else goes wrong. */
export const EMPLOYER_CATEGORIES: DocCategory[] = ["PHOTO", "INTRO_VIDEO", "WORK_VIDEO"];
const LIMIT = { image: 15 * MB, doc: 25 * MB, video: 300 * MB };

/** The type comes from the file's own first bytes, never from its name. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.subarray(4, 8).toString("latin1") === "ftyp") return /^qt/.test(b.subarray(8, 12).toString("latin1")) ? "video/quicktime" : "video/mp4";
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video/webm";
  return null;
}
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

/** Uses ClamAV when CLAMSCAN_PATH is set. Returns CLEAN, NOT_SCANNED, or throws when infected. */
async function scan(file: string): Promise<"CLEAN" | "NOT_SCANNED"> {
  const bin = process.env.CLAMSCAN_PATH;
  if (!bin) return "NOT_SCANNED";
  const code = await new Promise<number>((ok) => execFile(bin, ["--no-summary", file], { timeout: 120_000 }, (e) => ok(e ? Number((e as { code?: number }).code ?? 2) : 0)));
  if (code === 1) throw new AppError("The virus scan rejected this file");
  if (code !== 0) throw new AppError("The virus scan is not working. The file was not saved", 503);
  return "CLEAN";
}

export type Upload = { name: string; data: Buffer };
export type DocTarget = { ownerType: (typeof s.documents.$inferSelect)["ownerType"]; ownerId: string; category: DocCategory; candidateId?: string | null; applicationId?: string | null };

/** Saves the bytes, reads them back, compares the fingerprint, and only then writes the database row. */
export async function storeFile(q: Q, by: { id: string | null; label: string }, t: DocTarget, f: Upload) {
  const def = DOC_CATEGORIES[t.category];
  if (!def) throw new AppError("Unknown document type");
  const mime = sniff(f.data);
  const ok = mime && (def.kind === "video" ? mime.startsWith("video/") : def.kind === "image" ? mime.startsWith("image/") : mime.startsWith("image/") || mime === "application/pdf");
  if (!ok) throw new AppError(def.kind === "video" ? "Only MP4, MOV or WebM videos are accepted here" : def.kind === "image" ? "Only JPG or PNG pictures are accepted here" : "Only PDF, JPG or PNG files are accepted here");
  if (f.data.length > LIMIT[def.kind]) throw new AppError("The file is too large (limit {mb} MB)", 400, { mb: String(LIMIT[def.kind] / MB) });
  const sum = sha256(f.data), storageKey = `${sum.slice(0, 2)}/${randomToken(18)}.${EXT[mime]}`;
  const [same] = await q.select({ id: s.documents.id }).from(s.documents).where(and(eq(s.documents.ownerType, t.ownerType), eq(s.documents.ownerId, t.ownerId), eq(s.documents.category, t.category), eq(s.documents.sha256, sum), isNull(s.documents.removedAt)));
  if (same) throw new AppError("This exact file is already here");
  const full = path.join(FILES_DIR, storageKey), tmp = `${full}.part`;
  await mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  let scanStatus: "CLEAN" | "NOT_SCANNED";
  try {
    await writeFile(tmp, f.data, { mode: 0o600, flag: "wx" });
    scanStatus = await scan(tmp);
    if (sha256(await readFile(tmp)) !== sum) throw new AppError("The file could not be stored safely. Please try again", 500);
    await rename(tmp, full);
  } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
  try {
    const name = path.basename(f.name.replace(/[\u0000-\u001f\\]/g, "")).slice(0, 180) || `file.${EXT[mime]}`;
    const [doc] = await q.insert(s.documents).values({ ...t, fileName: name, storageKey, mime, size: f.data.length, sha256: sum, scanStatus, uploadedBy: by.id, uploadedLabel: by.label }).returning();
    return doc;
  } catch (e) { await unlink(full).catch(() => {}); throw e; }
}

export async function uploadDocument(c: Ctx, t: DocTarget, f: Upload) {
  need(c, "documents.upload");
  if (t.candidateId) await candidateInScope(c, t.candidateId);
  else if (t.ownerType === "SETTINGS") need(c, "settings.manage");
  else if (["EMPLOYER", "AGENCY", "SUPPLIER"].includes(t.ownerType)) need(c, "partners.edit");
  else needAny(c, "finance.record", "expenses.create", "finance.price");
  return db.transaction(async (tx) => {
    const doc = await storeFile(tx, { id: c.user.id, label: c.label }, t, f);
    if (t.category === "PHOTO" && t.candidateId) await tx.update(s.candidates).set({ photoDocId: doc.id, updatedAt: new Date() }).where(eq(s.candidates.id, t.candidateId));
    if (t.category === "LOGO" && t.ownerType !== "SETTINGS") {
      const tbl = { EMPLOYER: s.employers, AGENCY: s.agencies, SUPPLIER: s.recruiters }[t.ownerType as "EMPLOYER"];
      await tx.update(tbl).set({ logoDocId: doc.id }).where(eq(tbl.id, t.ownerId));
    }
    await audit(tx, c, { action: "FILE_UPLOADED", entity: "document", entityId: doc.id, summary: `${t.category}: ${doc.fileName}`, after: { ownerType: t.ownerType, ownerId: t.ownerId, size: doc.size } });
    return doc;
  });
}

/** May this person open this file? */
export async function documentForReader(c: Ctx, id: string) {
  const d = one(await db.select().from(s.documents).where(eq(s.documents.id, id)));
  const def = DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER;
  if (!c.staff) {
    const mine = d.candidateId && ((c.user.candidateId && d.candidateId === c.user.candidateId) || (c.user.agencyId && (await db.select({ a: s.candidates.agencyId }).from(s.candidates).where(eq(s.candidates.id, d.candidateId)))[0]?.a === c.user.agencyId));
    if (!mine || d.removedAt) throw notFound();
    return d;
  }
  if (d.candidateId) {
    await candidateInScope(c, d.candidateId);
    if (def.private && !can(c, "documents.private") && d.uploadedBy !== c.user.id) throw forbidden();
  } else if (["EXPENSE", "PAYMENT", "OBLIGATION"].includes(d.ownerType)) { if (d.uploadedBy !== c.user.id) needAny(c, "finance.view", "finance.confirm", "expenses.approve"); }
  else if (def.private) needAny(c, "finance.view", "finance.price", "partners.edit");
  return d;
}
export async function reviewDocument(c: Ctx, id: string, status: "APPROVED" | "REJECTED", note?: string) {
  need(c, "documents.review");
  const d = await documentForReader(c, id);
  if (status === "REJECTED" && !note?.trim()) throw new AppError("Please write the reason");
  await db.transaction(async (tx) => {
    await tx.update(s.documents).set({ status, reviewNote: note?.trim() || null, reviewedBy: c.user.id, reviewedAt: new Date() }).where(eq(s.documents.id, id));
    await audit(tx, c, { action: `FILE_${status}`, entity: "document", entityId: id, summary: d.fileName, after: { note } });
  });
}
/** Hides a file with a reason. The bytes stay on disk. */
export async function removeDocument(c: Ctx, id: string, reason: string) {
  need(c, "documents.review");
  const d = await documentForReader(c, id);
  if (!reason.trim()) throw new AppError("Please write the reason");
  await db.transaction(async (tx) => {
    await tx.update(s.documents).set({ removedAt: new Date(), removedReason: reason.trim() }).where(eq(s.documents.id, id));
    if (d.candidateId) await tx.update(s.candidates).set({ photoDocId: null }).where(and(eq(s.candidates.id, d.candidateId), eq(s.candidates.photoDocId, id)));
    await audit(tx, c, { action: "FILE_REMOVED", entity: "document", entityId: id, summary: d.fileName, after: { reason } });
  });
}
export const documentsOf = (ownerType: DocTarget["ownerType"], ownerId: string) => db.select().from(s.documents).where(and(eq(s.documents.ownerType, ownerType), eq(s.documents.ownerId, ownerId), isNull(s.documents.removedAt))).orderBy(desc(s.documents.createdAt));
export const candidateDocuments = (candidateId: string) => db.select().from(s.documents).where(and(eq(s.documents.candidateId, candidateId), isNull(s.documents.removedAt))).orderBy(desc(s.documents.createdAt));

export async function readStored(d: Pick<typeof s.documents.$inferSelect, "storageKey" | "sha256">) {
  const b = await readFile(path.join(FILES_DIR, d.storageKey)).catch(() => null);
  if (!b) throw new AppError("The file is missing from storage", 404);
  if (sha256(b) !== d.sha256) throw new AppError("The file in storage is damaged", 500);
  return b;
}
/** Streams with Range support so videos play and seek in the browser. */
export async function fileResponse(d: typeof s.documents.$inferSelect, req: Request, opts: { download?: boolean } = {}) {
  const full = path.join(FILES_DIR, d.storageKey);
  const st = await stat(full).catch(() => null);
  if (!st) return new Response("The file is missing from storage", { status: 404 });
  const headers: Record<string, string> = {
    "content-type": d.mime, "accept-ranges": "bytes", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "content-disposition": `${opts.download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(d.fileName)}`,
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  let start = 0, end = st.size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${st.size}` } });
    status = 206; headers["content-range"] = `bytes ${start}-${end}/${st.size}`;
  }
  headers["content-length"] = String(end - start + 1);
  const rs = createReadStream(full, { start, end });
  const body = new ReadableStream<Uint8Array>({
    start(ctl) { rs.on("data", (b) => { ctl.enqueue(new Uint8Array(b as Buffer)); if ((ctl.desiredSize ?? 1) <= 0) rs.pause(); }); rs.on("end", () => ctl.close()); rs.on("error", (e) => ctl.error(e)); },
    pull() { rs.resume(); }, cancel() { rs.destroy(); },
  });
  return new Response(body, { status, headers });
}
/** Compares every database record with the real files on disk. */
export async function verifyStorage(c: Ctx) {
  need(c, "settings.manage");
  const rows = await db.select({ id: s.documents.id, fileName: s.documents.fileName, storageKey: s.documents.storageKey, sha256: s.documents.sha256 }).from(s.documents);
  const bad: { id: string; fileName: string; problem: string }[] = [];
  for (const r of rows) await readStored(r).catch((e: AppError) => bad.push({ id: r.id, fileName: r.fileName, problem: e.code }));
  return { checked: rows.length, bad };
}
