// Reads .env without changing what is already set. --practice points to the practice copy.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
export const root = path.resolve(import.meta.dirname, "..");
export function settings(practice = process.argv.includes("--practice")) {
  const f = path.join(root, ".env"), file = existsSync(f) ? Object.fromEntries(readFileSync(f, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
  const e = { ...file, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => ["DATABASE_URL", "FILES_DIR", "BACKUP_DIR", "APP_SECRET"].includes(k))) };
  if (practice) Object.assign(e, { DATABASE_URL: "postgres://globebridge:local-only@127.0.0.1:5544/globebridge_practice", FILES_DIR: "data-practice/files" });
  return { url: e.DATABASE_URL ?? "postgres://globebridge:local-only@127.0.0.1:5544/globebridge", files: path.resolve(root, e.FILES_DIR ?? "data/files"), backups: path.resolve(root, e.BACKUP_DIR ?? "backups") };
}
