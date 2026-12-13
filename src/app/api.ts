import { getT } from "@/i18n/server";
import { currentCtx } from "@/server/auth";
import { AppError, toAppError, type Ctx } from "@/server/core";

/** Same-site check for uploads and other writes outside server actions. */
export function sameSite(req: Request) { const o = req.headers.get("origin"), h = req.headers.get("host"); if (!o || new URL(o).host !== h) throw new AppError("You do not have permission to do this", 403); }
/** A route for a signed-in person. Errors are answered in their language and never show technical details. */
export async function route(fn: (c: Ctx) => Promise<Response>): Promise<Response> {
  const t = await getT();
  try { const c = await currentCtx(); if (!c) throw new AppError("Please sign in again", 401); if (c.user.mustChangePassword) throw new AppError("Choose a new password first", 403); return await fn(c); }
  catch (e) { const x = toAppError(e); return Response.json({ error: t(x.code, x.vars) }, { status: x.status, headers: { "cache-control": "no-store" } }); }
}
export const file = (data: Buffer | Uint8Array, type: string, name: string, inline = false) => new Response(new Uint8Array(data), { headers: { "content-type": type, "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
