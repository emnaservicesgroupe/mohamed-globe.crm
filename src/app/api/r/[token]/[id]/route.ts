import { cookies } from "next/headers";
import { isUuid, sha256 } from "@/server/core";
import { fileResponse } from "@/server/files";
import { employerFile, gate, logShare } from "@/server/sharing";

/** Photo or video for an employer: only through a working link, only an approved file of a candidate in that link. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  try {
    const g = await gate(token, (await cookies()).get(`gb_share_${sha256(token).slice(0, 12)}`)?.value);
    if (!g.ok || !isUuid(id)) throw new Error("closed");
    const d = await employerFile(g.link, id), download = new URL(req.url).searchParams.has("download") && g.link.allowDownload;
    if (d.mime.startsWith("video/")) await logShare(g.link.id, "VIDEO_PLAYED", d.candidateId!);
    return await fileResponse({ ...d, fileName: `${d.category.toLowerCase()}${d.fileName.slice(d.fileName.lastIndexOf("."))}` }, req, { download });
  } catch { return new Response("Not found", { status: 404, headers: { "x-robots-tag": "noindex", "cache-control": "no-store" } }); }
}
