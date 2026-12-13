import pg from "pg";

/** Every test file starts from its own copy of the empty, migrated database, so the order of the files never matters. */
const url = new URL(process.env.DATABASE_URL!), admin = new URL(url), name = `gb_test_${process.pid}_${Date.now()}`;
admin.pathname = "/postgres";
const c = new pg.Client({ connectionString: admin.href });
await c.connect();
await c.query(`create database "${name}" template gb_test`);
await c.end();
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.href;
