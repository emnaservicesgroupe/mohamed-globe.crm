// Files from the candidate's personal upload page. No account: the link is the only key, checked on every file.
import { cookies, headers } from "next/headers";
import { sameSite } from "@/app/api";
import { getT, LOCALES } from "@/i18n/server";
import type { Locale } from "@/i18n/core";
import { AppError, toAppError } from "@/server/core";
import { uploadByToken } from "@/server/requests";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const v = (await cookies()).get("gb_lang")?.value as Locale, t = await getT(LOCALES.includes(v) ? v : "en");
  try {
    sameSite(req);
    if (Number(req.headers.get("content-length") ?? 0) > 310 * 1024 * 1024) throw new AppError("The file is too large (limit {mb} MB)", 413, { mb: "300" });
    const h = await headers(), ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",").pop() ?? "local").trim();
    const fd = await req.formData(), f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new AppError("Choose a file");
    await uploadByToken((await params).token, String(fd.get("category") ?? ""), { name: f.name, data: Buffer.from(await f.arrayBuffer()) }, ip);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const x = toAppError(e);
    return Response.json({ error: t(x.code, x.vars) }, { status: x.status, headers: { "cache-control": "no-store" } });
  }
}
