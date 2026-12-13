// Local PostgreSQL that lives inside the project folder. No Docker and no installation needed.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
export const portOpen = (port) =>
  new Promise((ok) => {
    const s = connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), ok(true))).once("error", () => ok(false));
  });

export async function startPg({ dir = ".localdb", port = 5544, database = "globebridge", persistent = true } = {}) {
  if (await portOpen(port)) return null; // already running
  const databaseDir = path.join(root, dir);
  const pg = new EmbeddedPostgres({
    databaseDir, port, user: "globebridge", password: "local-only", persistent,
    initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: () => {}, onError: () => {},
  });
  const fresh = !existsSync(path.join(databaseDir, "PG_VERSION"));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase(database);
  return pg;
}
/** Creates a second database in the same local server when it is missing. */
export async function ensureDatabase(name, port = 5544) {
  const { default: pg } = await import("pg");
  const c = new pg.Client({ host: "127.0.0.1", port, user: "globebridge", password: "local-only", database: "postgres" });
  await c.connect();
  if (!(await c.query("select 1 from pg_database where datname = $1", [name])).rowCount) await c.query(`create database ${name.replace(/[^a-z_]/g, "")}`);
  await c.end();
}
