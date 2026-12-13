import { route } from "@/app/api";
import { db, s } from "@/db";
import { audit } from "@/server/core";
import { DOC_CATEGORIES, documentForReader, fileResponse, type DocCategory } from "@/server/files";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => route(async (c) => {
  const d = await documentForReader(c, (await params).id), download = new URL(req.url).searchParams.has("download");
  // Opening a private document leaves a trace. Pictures in lists and video ranges do not fill the log.
  if (DOC_CATEGORIES[d.category as DocCategory]?.private && !req.headers.get("range")) await audit(db, c, { action: "FILE_OPENED", entity: "document", entityId: d.id, summary: d.fileName });
  void s; return fileResponse(d, req, { download });
});
