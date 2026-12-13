// Puts a backup into a NEW database and a NEW folder, then compares everything. Your present data is not touched.
//   npm run restore -- backups/<folder>
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { cp, readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { spawnSync } from "node:child_process";
import { createGunzip } from "node:zlib";
import pg from "pg";
import { listFiles } from "./backup.mjs";
import { root, settings } from "./env.mjs";
import { startPg } from "./pg.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
export async function restore(dir, url, filesRoot) {
  const info = JSON.parse(await readFile(path.join(dir, "backup.json"), "utf8")), dump = path.join(dir, "database.jsonl.gz");
  if (sha(await readFile(dump)) !== info.databaseSha256) throw new Error("The backup file is damaged (its fingerprint is different)");
  const name = `globebridge_restored_${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`, target = new URL(url); target.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: url }); await admin.connect();
  await admin.query(`create database "${name}"`); await admin.end();
  const r = spawnSync(path.join(root, "node_modules/.bin/tsx"), [path.join(root, "scripts/migrate.ts"), "--no-backup"], { cwd: root, env: { ...process.env, DATABASE_URL: target.href }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`The new database could not be prepared: ${r.stderr}`);
  const c = new pg.Client({ connectionString: target.href }); await c.connect();
  try {
    await c.query("begin"); await c.query("set local session_replication_role = replica"); // rows come back exactly as they were, without running the rules again
    let table = "", part = [];
    const flush = async () => { if (part.length) { await c.query(`insert into ${table} overriding system value select * from json_populate_recordset(null::${table}, $1::json)`, [`[${part.join(",")}]`]); part = []; } };
    for await (const l of createInterface({ input: createReadStream(dump).pipe(createGunzip()), crlfDelay: Infinity })) {
      if (l.startsWith('{"table":')) { await flush(); const [s, t] = JSON.parse(l).table.split("."); table = `"${s}"."${t}"`; await c.query(`delete from ${table}`); continue; }
      part.push(l); if (part.length >= 500) await flush();
    }
    await flush();
    for (const q of info.sequences) await c.query("select setval($1::regclass, $2::bigint, true)", [q.name, q.v]);
    await c.query("commit");
    for (const [t, n] of Object.entries(info.counts)) { const [s, x] = t.split("."), { rows } = await c.query(`select count(*)::int as n from "${s}"."${x}"`); if (rows[0].n !== n) throw new Error(`${t}: ${rows[0].n} rows instead of ${n}`); }
  } finally { await c.end(); }
  const files = path.join(filesRoot, name);
  if (existsSync(path.join(dir, "files"))) await cp(path.join(dir, "files"), files, { recursive: true });
  const have = await listFiles(files);
  for (const [f, sum] of Object.entries(info.files)) if (!have.includes(f) || sha(await readFile(path.join(files, f))) !== sum) throw new Error(`File missing or damaged: ${f}`);
  return { name, url: target.href, files, rows: Object.values(info.counts).reduce((a, b) => a + b, 0), count: have.length };
}
if (process.argv[1] === import.meta.filename) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith("--")), cfg = settings();
  if (!dir || !existsSync(path.join(dir, "backup.json"))) { console.error("Write the backup folder, for example:  npm run restore -- backups/2026-12-13T10-00-00_globebridge"); process.exit(1); }
  const server = new URL(cfg.url).port === "5544" ? await startPg() : null;
  try { const r = await restore(path.resolve(dir), cfg.url, path.join(root, "data/restored")); console.log(`Restored and checked: ${r.rows} rows and ${r.count} files.\nNothing of your present data was changed.\n\nTo work with the restored copy, stop the CRM and write these two lines in .env:\nDATABASE_URL=${r.url}\nFILES_DIR=${path.relative(root, r.files)}`); }
  catch (e) { console.error("The restore FAILED. Your present data was not changed.\n", e.message); process.exitCode = 1; } finally { await server?.stop(); }
}
