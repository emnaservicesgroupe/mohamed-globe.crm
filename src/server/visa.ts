import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, s } from "@/db";
import { AppError, audit, can, need, today, type Ctx } from "./core";
import { storeFile, type Upload } from "./files";
import { moveStage, parse, stageList } from "./people";
import { applicationInScope } from "./scope";

const opt = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), t.nullable());
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
export const visaInput = z.object({ applicationId: z.uuid(), number: opt(z.string().trim().max(50)), issuedOn: day, expiresOn: day, note: opt(z.string().trim().max(1000)) });
const ENDED = ["REJECTED", "CANCELLED", "COMPLETED"];

/**
 * The visa arrived: one action stores the visa file on the application, marks the visa step as approved
 * with its number and dates, and moves the application forward to "Visa Approved". Nothing is done halfway.
 */
export async function recordVisa(c: Ctx, raw: unknown, f: Upload) {
  if (!c.staff) throw new AppError("You do not have permission to do this", 403);
  need(c, "documents.upload"); need(c, "applications.edit");
  const i = parse(visaInput, raw), a = await applicationInScope(c, i.applicationId);
  if (i.issuedOn > today()) throw new AppError("A visa issue date is in the future");
  if (i.expiresOn < i.issuedOn) throw new AppError("A visa expiry date is before its issue date");
  if (ENDED.includes(a.stage)) throw new AppError("This application is closed");
  const stages = await stageList(), target = stages.find((x) => x.code === "VISA_APPROVED"), now = stages.find((x) => x.code === a.stage);
  return db.transaction(async (tx) => {
    const doc = await storeFile(tx, { id: c.user.id, label: c.label }, { ownerType: "CANDIDATE", ownerId: a.candidateId, candidateId: a.candidateId, applicationId: a.id, category: "VISA" }, f);
    // Staff who check documents accept their own upload at once; otherwise the visa waits for a manager like any file.
    if (can(c, "documents.review")) await tx.update(s.documents).set({ status: "APPROVED", reviewedBy: c.user.id, reviewedAt: new Date() }).where(eq(s.documents.id, doc.id));
    const step = { status: "APPROVED" as const, reference: i.number, happensOn: i.issuedOn, expiresOn: i.expiresOn, note: i.note, updatedAt: new Date() };
    const [old] = await tx.select().from(s.procedures).where(and(eq(s.procedures.applicationId, a.id), eq(s.procedures.kind, "VISA"))).orderBy(desc(s.procedures.createdAt)).limit(1);
    const [proc] = old ? await tx.update(s.procedures).set(step).where(eq(s.procedures.id, old.id)).returning() : await tx.insert(s.procedures).values({ ...step, kind: "VISA", applicationId: a.id, createdBy: c.user.id }).returning();
    // Forward only: an application already past the visa, or waiting on a side stage, keeps its stage.
    const moved = !!target?.active && now?.kind === "MAIN" && now.sort < target.sort;
    if (moved) await moveStage(c, a.id, "VISA_APPROVED", null, tx);
    await audit(tx, c, { action: "VISA_RECORDED", entity: "application", entityId: a.id, summary: `${a.ref}: ${i.number ?? "—"} ${i.issuedOn} → ${i.expiresOn}`, after: { documentId: doc.id, procedureId: proc.id, moved } });
    return { doc, procedure: proc, moved };
  });
}
