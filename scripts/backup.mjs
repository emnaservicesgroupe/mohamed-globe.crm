// Saves the whole database and every file in one new folder under backups/.   npm run backup   (add -- --practice for the practice copy)
// It only reads. Old backups are never removed.
import { createHash } from "node:crypto";
import { constants, createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { createGzip } from "node:zlib";
import pg from "pg";
import { settings } from "./env.mjs";
import { startPg } from "./pg.mjs";

export async function listFiles(dir, base = dir) { if (!existsSync(dir)) return []; return (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))])))).flat().sort(); }
export async function backup({ url, files, backups }, label = "") {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19), name = new URL(url).pathname.slice(1), dir = path.join(backups, `${stamp}_${name}${label ? `_${label}` : ""}`), tmp = `${dir}.part`;
  await mkdir(tmp, { recursive: true, mode: 0o700 });
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    await c.query("begin isolation level repeatable read read only"); // one moment in time, even while people work
    const { rows: tables } = await c.query("select schemaname as s, tablename as t from pg_tables where schemaname in ('public','drizzle') order by 1, 2");
    const gz = createGzip(), out = createWriteStream(path.join(tmp, "database.jsonl.gz"), { mode: 0o600 }), hash = createHash("sha256"), counts = {};
    gz.on("data", (b) => hash.update(b)); gz.pipe(out);
    const line = async (v) => { if (!gz.write(`${v}\n`)) await once(gz, "drain"); };
    for (const { s, t } of tables) {
      const q = `"${s}"."${t}"`; counts[`${s}.${t}`] = 0;
      await line(JSON.stringify({ table: `${s}.${t}` }));
      await c.query(`declare cur no scroll cursor for select row_to_json(x)::text as j from ${q} x`);
      for (;;) { const { rows } = await c.query("fetch 500 from cur"); if (!rows.length) break; counts[`${s}.${t}`] += rows.length; for (const r of rows) await line(r.j); }
      await c.query("close cur");
    }
    const { rows: seq } = await c.query("select schemaname||'.'||sequencename as name, last_value::text as v from pg_sequences where last_value is not null");
    gz.end(); await once(out, "close"); await c.query("commit");
    // Files are copied after the database picture, so every file that the database knows is there.
    if (existsSync(files)) await cp(files, path.join(tmp, "files"), { recursive: true, mode: constants.COPYFILE_FICLONE, filter: (f) => !f.endsWith(".part") });
    const sums = {}; for (const f of await listFiles(path.join(tmp, "files"))) sums[f] = createHash("sha256").update(await readFile(path.join(tmp, "files", f))).digest("hex");
    await writeFile(path.join(tmp, "backup.json"), JSON.stringify({ made: new Date().toISOString(), database: name, version: 1, counts, sequences: seq, databaseSha256: hash.digest("hex"), files: sums }, null, 1), { mode: 0o600 });
    await rename(tmp, dir);
    return { dir, rows: Object.values(counts).reduce((a, b) => a + b, 0), files: Object.keys(sums).length };
  } finally { await c.end(); }
}
if (process.argv[1] === import.meta.filename) {
  const cfg = settings(), server = new URL(cfg.url).port === "5544" ? await startPg() : null;
  try { const r = await backup(cfg); console.log(`Backup finished: ${r.dir}\n${r.rows} database rows and ${r.files} files.\nAlso keep a copy of the file .env in a safe place: without it, saved keys and open employer links cannot be read.`); }
  catch (e) { console.error("The backup FAILED:", e.message); process.exitCode = 1; } finally { await server?.stop(); }
}
