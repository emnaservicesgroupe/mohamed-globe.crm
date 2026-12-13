import { route, sameSite } from "@/app/api";
import { intake } from "@/server/ai";
import { AppError } from "@/server/core";

export const maxDuration = 300;
export const POST = (req: Request) => route(async (c) => {
  sameSite(req);
  if (Number(req.headers.get("content-length") ?? 0) > 320 * 1024 * 1024) throw new AppError("The file is too large (limit {mb} MB)", 413, { mb: "300" });
  const fd = await req.formData(), files = fd.getAll("files").filter((x): x is File => x instanceof File && x.size > 0);
  const r = await intake(c, await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }))), fd.get("allowSimilar") === "1");
  return Response.json({ candidate: r.candidate && { id: r.candidate.id, ref: r.candidate.ref }, extraction: r.extraction, duplicates: r.duplicates, dropped: r.dropped, filed: r.filed });
});
