import { route, sameSite } from "@/app/api";
import { AppError, rateLimit } from "@/server/core";
import { recordVisa } from "@/server/visa";

/** The visa file and its details arrive together, so the file, the visa step and the stage change are saved as one. */
export const POST = (req: Request) => route(async (c) => {
  sameSite(req);
  if (Number(req.headers.get("content-length") ?? 0) > 30 * 1024 * 1024) throw new AppError("The file is too large (limit {mb} MB)", 413, { mb: "25" });
  await rateLimit(`upload:${c.user.id}`, 300, 3600);
  const fd = await req.formData(), f = fd.get("file"), g = (k: string) => String(fd.get(k) ?? "");
  if (!(f instanceof File) || !f.size) throw new AppError("Choose a file");
  const r = await recordVisa(c, { applicationId: g("applicationId"), number: g("number"), issuedOn: g("issuedOn"), expiresOn: g("expiresOn"), note: g("note") }, { name: f.name, data: Buffer.from(await f.arrayBuffer()) });
  return Response.json({ id: r.doc.id, moved: r.moved });
});
