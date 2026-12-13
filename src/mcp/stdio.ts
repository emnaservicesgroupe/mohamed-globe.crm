// For AI programs on this computer. Start: GB_TOKEN=... npm run mcp --silent
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
const { tokenContext } = await import("@/server/tools");
const { mcpServer } = await import("./server");

const who = await tokenContext(process.env.GB_TOKEN ?? "");
if (!who) { console.error("GB_TOKEN is missing, expired or revoked. Create an access key in the CRM: My account (click your name) > Access keys."); process.exit(1); }
await mcpServer(who.ctx, who.allowed).connect(new StdioServerTransport());
