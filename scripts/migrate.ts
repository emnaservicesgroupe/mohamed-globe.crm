import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "../src/db";
import { backup } from "./backup.mjs";
import { settings } from "./env.mjs";

// A database that already has data is saved before its structure changes.
const all = (JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: unknown[] }).entries.length;
const done = await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`).then((r) => Number(r.rows[0].n)).catch(() => 0);
if (done > 0 && done < all && !process.argv.includes("--no-backup")) { const r = await backup({ ...settings(false), url: process.env.DATABASE_URL ?? settings(false).url }, "before-update"); console.log(`Saved before the update: ${r.dir}`); }
await migrate(db, { migrationsFolder: "drizzle" });
console.log("Database is up to date.");
await pool.end();
