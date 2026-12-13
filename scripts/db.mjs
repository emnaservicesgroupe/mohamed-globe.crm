import { startPg } from "./pg.mjs";

const pg = await startPg();
console.log(pg ? "Local database started on 127.0.0.1:5544 (Ctrl+C stops it)." : "Local database is already running.");
if (pg) {
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
