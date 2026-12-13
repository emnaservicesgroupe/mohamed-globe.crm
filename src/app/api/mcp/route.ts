import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { mcpServer } from "@/mcp/server";
import { rateLimit, toAppError } from "@/server/core";
import { tokenContext } from "@/server/tools";

async function handle(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return Response.json({ error: "Origin not allowed" }, { status: 403 });
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const who = await tokenContext(token);
  if (!who) return Response.json({ error: "Missing, expired or revoked access key" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  try { await rateLimit(`mcp:${who.ctx.user.id}`, 600, 600); } catch (e) { return Response.json({ error: toAppError(e).code }, { status: 429 }); }
  // Stateless: one server per request, so one person's session can never be reused by another.
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await mcpServer(who.ctx, who.allowed).connect(transport);
  return transport.handleRequest(req);
}
export const POST = handle;
export const GET = () => new Response(null, { status: 405 });
export const DELETE = GET;
