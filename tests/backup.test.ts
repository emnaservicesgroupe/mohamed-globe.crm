import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { expect, it } from "vitest";
import { db, s } from "@/db";
import { today } from "@/server/core";
import { uploadDocument } from "@/server/files";
import { recordPayment } from "@/server/finance";
import { createCandidate } from "@/server/people";
import { backup } from "../scripts/backup.mjs";
import { restore } from "../scripts/restore.mjs";
import { account, fails, key, user } from "./helpers";

it("a backup comes back complete in a new database, with files and rules, and a damaged one is refused", async () => {
  const boss = await user("SUPER_ADMIN"), k = await createCandidate(boss, { firstName: "نور", lastName: "Backup", skills: ["a \"quote\"", "b\\c"], languages: [{ code: "ar", level: "NATIVE" }] });
  await uploadDocument(boss, { ownerType: "CANDIDATE", ownerId: k.id, candidateId: k.id, category: "CV" }, { name: "cv.pdf", data: Buffer.from("%PDF-1.4 backup") });
  await recordPayment(boss, { direction: "IN", partyType: "CANDIDATE", partyId: k.id, amount: "123.45", currency: "EUR", method: "CASH", accountId: await account(), paidOn: today(), idempotencyKey: key(), confirmNow: true });
  const dir = mkdtempSync(path.join(tmpdir(), "gb-backup-")), url = process.env.DATABASE_URL!;
  try {
    const b = await backup({ url, files: process.env.FILES_DIR!, backups: dir }), before = await db.select().from(s.candidates), r = await restore(b.dir, url, path.join(dir, "restored"));
    expect(r.rows).toBe(b.rows); expect(r.count).toBe(b.files); expect(b.files).toBeGreaterThan(0);
    const c = new pg.Client({ connectionString: r.url }); await c.connect();
    const { rows } = await c.query("select * from candidates where id = $1", [k.id]); expect(rows[0].first_name).toBe("نور"); expect(rows[0].skills).toEqual(k.skills); expect((await c.query("select count(*)::int as n from candidates")).rows[0].n).toBe(before.length);
    expect((await c.query("select amount from payments where party_id = $1", [k.id])).rows[0].amount).toBe("123.450"); await expect(c.query("delete from payments")).rejects.toThrow(); await c.end(); // the protection rules are there too
    appendFileSync(path.join(b.dir, "database.jsonl.gz"), "x"); await fails(restore(b.dir, url, path.join(dir, "r2")), /damaged/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 60_000);
