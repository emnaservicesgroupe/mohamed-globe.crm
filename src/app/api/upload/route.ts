import { eq } from "drizzle-orm";
import { route, sameSite } from "@/app/api";
import { db, s } from "@/db";
import { AppError, audit, isUuid, need, notify, rateLimit } from "@/server/core";
import { DOC_CATEGORIES, storeFile, uploadDocument, type DocCategory } from "@/server/files";
import { candidateInScope } from "@/server/scope";

const OWN: DocCategory[] = ["PHOTO", "PASSPORT", "BIRTH_CERTIFICATE", "CV", "WORK_CERTIFICATE", "EDUCATION_CERTIFICATE", "PASSPORT_PHOTO", "INTRO_VIDEO", "WORK_VIDEO", "POLICE_RECORD", "OTHER"];
export const POST = (req: Request) => route(async (c) => {
  sameSite(req);
  if (Number(req.headers.get("content-length") ?? 0) > 310 * 1024 * 1024) throw new AppError("The file is too large (limit {mb} MB)", 413, { mb: "300" });
  await rateLimit(`upload:${c.user.id}`, 300, 3600);
  const fd = await req.formData(), f = fd.get("file"), g = (k: string) => String(fd.get(k) ?? "");
  if (!(f instanceof File) || !f.size) throw new AppError("Choose a file");
  const category = g("category") as DocCategory, ownerType = g("ownerType") as "CANDIDATE", ownerId = g("ownerId"), up = { name: f.name, data: Buffer.from(await f.arrayBuffer()) };
  if (!(category in DOC_CATEGORIES)) throw new AppError("Unknown document type");
  if (ownerType !== ("SETTINGS" as string) && !isUuid(ownerId)) throw new AppError("Not found", 404);
  if (!c.staff) {
    // Agencies and candidates add files to their own candidates only; staff check them afterwards.
    if (ownerType !== "CANDIDATE" || !OWN.includes(category)) throw new AppError("You do not have permission to do this", 403);
    const k = await candidateInScope(c, ownerId);
    const d = await db.transaction(async (tx) => {
      const x = await storeFile(tx, { id: c.user.id, label: c.label }, { ownerType, ownerId, candidateId: ownerId, category }, up);
      if (category === "PHOTO" && !k.photoDocId) await tx.update(s.candidates).set({ photoDocId: x.id }).where(eq(s.candidates.id, ownerId));
      await audit(tx, c, { action: "FILE_UPLOADED", entity: "document", entityId: x.id, summary: `${category}: ${x.fileName}` });
      await notify(tx, [k.assignedTo], "New file for {ref}", `/candidates/${k.id}?tab=documents`, { ref: k.ref });
      return x;
    });
    return Response.json({ id: d.id });
  }
  if (ownerType === ("SETTINGS" as string)) {
    need(c, "settings.manage");
    const d = await uploadDocument(c, { ownerType: "SETTINGS", ownerId: "logo", category: "LOGO" }, up), v = { value: { docId: d.id }, updatedBy: c.user.id, updatedAt: new Date() };
    await db.insert(s.settings).values({ key: "logo", ...v }).onConflictDoUpdate({ target: s.settings.key, set: v });
    return Response.json({ id: d.id });
  }
  const d = await uploadDocument(c, { ownerType, ownerId, category, candidateId: ownerType === "CANDIDATE" ? ownerId : null }, up);
  return Response.json({ id: d.id });
});
