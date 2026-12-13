import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

// DATE stays a plain "YYYY-MM-DD" string: no timezone shifts. NUMERIC stays a string: no rounding.
pg.types.setTypeParser(1082, (v) => v);

const g = globalThis as unknown as { gbPool?: pg.Pool };
export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://globebridge:local-only@127.0.0.1:5544/globebridge";
export const pool = (g.gbPool ??= new pg.Pool({ connectionString: DATABASE_URL, max: 10 }));
export const db = drizzle(pool, { schema });
export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Anything that can run a query: the pool or an open transaction. */
export type Q = DB | Tx;
export * as s from "./schema";
