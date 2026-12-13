// Starts everything on this computer: database, updates, lists, and the website.
//   npm run local            your own copy       http://localhost:3200
//   npm run local:practice   TEST data copy      http://localhost:3201
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { portOpen, startPg, ensureDatabase } from "./pg.mjs";

const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);
const practice = process.argv.includes("--practice"), noOpen = process.argv.includes("--no-open");
const port = practice ? 3201 : 3200, url = `http://localhost:${port}`;
if (!existsSync(".env")) writeFileSync(".env", `DATABASE_URL=postgres://globebridge:local-only@127.0.0.1:5544/globebridge\nAPP_SECRET=${randomBytes(48).toString("base64url")}\nAPP_URL=http://localhost:3200\nFILES_DIR=data/files\n`, { mode: 0o600 });
const file = Object.fromEntries(readFileSync(".env", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const env = { ...process.env, ...file, ...(practice ? { DATABASE_URL: "postgres://globebridge:local-only@127.0.0.1:5544/globebridge_practice", APP_URL: url, FILES_DIR: "data-practice/files", APP_MODE: "practice" } : {}) };

if (await portOpen(port)) { console.log(`Already running: ${url}`); if (!noOpen) spawn("open", [url]); process.exit(0); }
const pg = await startPg();
if (practice) await ensureDatabase("globebridge_practice");
const run = (cmd, args) => { const r = spawnSync(cmd, args, { env, stdio: "inherit" }); if (r.status !== 0) { console.error("\nThe start stopped because of the error above."); pg?.stop().finally(() => process.exit(1)); throw new Error("stopped"); } };
const bin = (n) => path.join("node_modules", ".bin", n);
run(bin("tsx"), ["scripts/migrate.ts"]);
run(bin("tsx"), [practice ? "scripts/demo.ts" : "scripts/seed.ts"]);

// Build only when a source file is newer than the last build.
const newest = (d) => readdirSync(d, { withFileTypes: true }).reduce((m, e) => Math.max(m, e.isDirectory() ? newest(path.join(d, e.name)) : statSync(path.join(d, e.name)).mtimeMs), 0);
const built = existsSync(".next/BUILD_ID") ? statSync(".next/BUILD_ID").mtimeMs : 0;
if (Math.max(newest("src"), statSync("next.config.ts").mtimeMs, statSync("package-lock.json").mtimeMs) > built) { console.log("Preparing the website (about a minute, only after an update)..."); run(bin("next"), ["build"]); }

const web = spawn(bin("next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { env, stdio: "inherit" });
const stop = async () => { web.kill("SIGTERM"); await pg?.stop(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
web.on("exit", stop);
for (let i = 0; i < 60 && !(await portOpen(port)); i++) await new Promise((r) => setTimeout(r, 500));
console.log(`\n  Globe Bridge CRM${practice ? " - PRACTICE COPY (test data)" : ""} is open at ${url}\n  Your login is in the file ${practice ? "PRACTICE_LOGINS.txt" : "LOCAL_LOGINS.txt"}\n  Keep this window open. Press Ctrl+C to stop.\n`);
if (!noOpen) spawn("open", [url]);
