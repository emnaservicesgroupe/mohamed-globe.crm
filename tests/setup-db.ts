import { rmSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
// @ts-expect-error plain JavaScript helper
import { startPg } from "../scripts/pg.mjs";

/** A separate, empty PostgreSQL for tests only. It never touches the database you work in. */
export default async function setup() {
  rmSync(".testdb", { recursive: true, force: true });
  rmSync(".testdb-files", { recursive: true, force: true });
  const server = await startPg({ dir: ".testdb", port: 5599, database: "gb_test", persistent: false });
  if (!server) throw new Error("Port 5599 is busy");
  const pool = new pg.Pool({ connectionString: "postgres://globebridge:local-only@127.0.0.1:5599/gb_test" });
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
  return async () => { await server.stop(); rmSync(".testdb", { recursive: true, force: true }); rmSync(".testdb-files", { recursive: true, force: true }); };
}
