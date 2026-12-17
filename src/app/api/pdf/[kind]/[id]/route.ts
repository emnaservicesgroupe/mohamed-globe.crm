import { file, route } from "@/app/api";
import { getT } from "@/i18n/server";
import { notFound } from "@/server/core";
import { iformPdf, invoicePdf, receiptPdf } from "@/server/pdf";

export const GET = (req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => route(async (c) => {
  const { kind, id } = await params, q = new URL(req.url).searchParams, l = (["en", "ar", "fr", "sq"] as const).find((x) => x === q.get("lang")), t = await getT(l);
  if (kind === "iform") { const r = await iformPdf(c, id); return file(r.data, "application/pdf", r.name, !q.has("download")); }
  if (kind !== "invoice" && kind !== "receipt") throw notFound();
  const r = await (kind === "invoice" ? invoicePdf : receiptPdf)(c, id, t);
  return file(r.data, "application/pdf", r.name, !q.has("download"));
});
