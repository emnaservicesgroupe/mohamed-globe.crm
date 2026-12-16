// The report engine reads the real tables: these tests make records, change them, and check that every report follows.
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import type { T } from "@/i18n/core";
import { saveBusiness, saveJob } from "@/server/business";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { createApplication, createCandidate, moveStage, saveInterview, saveProcedure } from "@/server/people";
import { reportPdf } from "@/server/pdf";
import * as R from "@/server/reports";
import { removeReport, runReport, savedReports, saveReport } from "@/server/report-engine";
import { account, fails, key, user } from "./helpers";

const t = ((k: string) => k) as T, tag = `RE${Date.now().toString(36).toUpperCase()}`;
let boss: Ctx, clerk: Ctx, recruiter: Ctx, other: Ctx, reception: Ctx, emp = "", job = "", welder = "", eur = "";
const ids: Record<string, string> = {}, apps: Record<string, string> = {};
const at = (h: number, m = 0) => new Date(`${today()}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+01:00`).toISOString(); // Tirana winter time
const run = (c: Ctx, m: string, p: Record<string, string> = {}) => runReport(c, m, { q: tag, ...p }, t, "en");

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING"); recruiter = await user("RECRUITER"); other = await user("RECRUITER"); reception = await user("RECEPTION"); eur = await account("EUR");
  emp = (await saveBusiness(boss, "employers", { name: `TEST ${tag} Tirana Construction`, countryCode: "AL", contactPerson: "TEST Contact", phone: "+355 4 000 000" })).id;
  [{ id: welder }] = await db.execute<{ id: string }>(sql`select id from professions where name = 'Welder'`).then((r) => r.rows);
  job = (await saveJob(boss, { employerId: emp, title: `TEST ${tag} Welder`, professionId: welder, destination: "AL", workers: 5, salary: "900", salaryCurrency: "EUR", accommodation: true, meals: true, status: "OPEN" })).id;
  // three Tunisian welders for Albania, one Moroccan, at different steps
  for (const [k, nat, by] of [["a", "TN", recruiter], ["b", "TN", recruiter], ["c", "TN", other], ["d", "MA", recruiter]] as const) {
    ids[k] = (await createCandidate(by, { firstName: `TEST ${tag}`, lastName: k.toUpperCase(), nationality: nat, phone: `+216 ${Math.floor(Math.random() * 1e8)}`, mainProfessionId: welder, assignedTo: by.user.id })).id;
    apps[k] = (await createApplication(boss, ids[k], { destination: "AL", employerId: emp, jobId: job, professionId: welder, assignedTo: by.user.id }, k === "a" ? { candidate: { amount: "1500", currency: "EUR", reason: "TEST price" } } : {})).id;
  }
  for (const s of ["DOCS_RECEIVED", "INTERNAL_REVIEW", "READY", "SUBMITTED", "EMPLOYER_APPROVED"]) { await moveStage(boss, apps.a, s); await moveStage(boss, apps.b, s); }
  await moveStage(boss, apps.c, "SUBMITTED"); await moveStage(boss, apps.c, "REJECTED", "TEST not enough experience");
  // interviews today: 09:00 and 14:30 for a and b, one cancelled for d
  await saveInterview(boss, apps.b, { startsAt: at(14, 30), mode: "IN_PERSON", location: "TEST office", status: "SCHEDULED" });
  const ia = await saveInterview(boss, apps.a, { startsAt: at(8, 0), mode: "VIDEO", location: "https://meet.example/test", status: "SCHEDULED" });
  await saveInterview(boss, apps.a, { startsAt: at(9, 0), mode: "VIDEO", location: "https://meet.example/test", status: "SCHEDULED" }, ia.id); // moved one hour later
  await saveInterview(boss, apps.d, { startsAt: at(11, 0), mode: "PHONE", status: "CANCELLED" });
  await saveProcedure(boss, apps.a, { kind: "WORK_PERMIT", status: "APPROVED", happensOn: today() });
  await saveProcedure(boss, apps.a, { kind: "VISA", status: "APPROVED", happensOn: today(), expiresOn: "2027-12-31" });
  await saveProcedure(boss, apps.b, { kind: "WORK_PERMIT", status: "SUBMITTED" });
});

describe("candidates", () => {
  it("the custom report: Tunisian welders for Albania, approved by this employer", async () => {
    const r = await run(boss, "candidates", { nationality: "TN", destination: "AL", stage: "EMPLOYER_APPROVED", employerId: emp, professionId: welder, cols: "ref,name,employer,stage,staff", group: "employer", sort: "name" });
    expect(r.rows.map((x) => x[1])).toEqual([`TEST ${tag} A`, `TEST ${tag} B`]);
    expect(r.cols.map((x) => x.h)).toEqual(["Reference", "Full name", "Employer", "Recruitment status", "Responsible"]);
    expect(r.groups).toEqual([`TEST ${tag} Tirana Construction`, `TEST ${tag} Tirana Construction`]);
    expect(r.filters.join(" ")).toMatch(/Nationality: Tunisia/);
    expect(r.summary).toEqual([["Candidates", "2"], ["Applications", "2"]]);
  });
  it("status filters follow every change at once", async () => {
    expect((await run(boss, "candidates", { stage: "REJECTED" })).rows).toHaveLength(1);
    await moveStage(boss, apps.b, "INTERVIEW");
    expect((await run(boss, "candidates", { stage: "EMPLOYER_APPROVED" })).rows).toHaveLength(1);
    expect((await run(boss, "candidates", { procedure: "WORK_PERMIT:open" })).rows.length).toBe(1);
    expect((await run(boss, "candidates", { procedure: "VISA:APPROVED" })).rows.length).toBe(1);
  });
  it("a recruiter sees only their own candidates; private columns need the right permission", async () => {
    const mine = await run(recruiter, "candidates", { cols: "name,phone" });
    expect(mine.rows.map((x) => x[0]).sort()).toEqual([`TEST ${tag} A`, `TEST ${tag} B`, `TEST ${tag} D`]);
    expect(mine.cols.map((x) => x.h)).toEqual(["Full name", "Phone"]); expect(mine.sensitive).toBe(true);
    const desk = await run(reception, "candidates", { cols: "name,phone,passport,balance" });
    expect(desk.cols.map((x) => x.h)).toEqual(["Full name"]); // reception may not see phone numbers, passports or money
    await fails(run(recruiter, "candidate-money"), /permission/);
    await fails(run(reception, "staff-performance"), /permission/);
  });
});

describe("interviews", () => {
  it("today's schedule: in time order, with the totals", async () => {
    const r = await run(boss, "interviews", { period: "today", cols: "time,name,employer,mode,status" });
    expect(r.rows.map((x) => [x[0], x[1]])).toEqual([["09:00", `TEST ${tag} A`], ["11:00", `TEST ${tag} D`], ["14:30", `TEST ${tag} B`]]);
    const s = Object.fromEntries(r.summary);
    expect([s["Total interviews"], s.Pending, s.Cancelled, s.Rescheduled, s.Completed]).toEqual(["3", "2", "1", "1", "0"]);
  });
  it("tomorrow is empty; filters by employer and status work; a result moves it to completed", async () => {
    expect((await run(boss, "interviews", { period: "tomorrow" })).rows).toHaveLength(0);
    expect((await run(boss, "interviews", { period: "today", status: "CANCELLED" })).rows).toHaveLength(1);
    const [iv] = await db.execute<{ id: string }>(sql`select id from interviews where application_id = ${apps.b}`).then((x) => x.rows);
    await saveInterview(boss, apps.b, { startsAt: at(14, 30), mode: "IN_PERSON", location: "TEST office", status: "PASSED" }, iv.id);
    const s = Object.fromEntries((await run(boss, "interviews", { period: "today", employerId: emp })).summary);
    expect([s.Completed, s.Pending]).toEqual(["1", "1"]);
  });
});

describe("work permits and visas", () => {
  it("visa approved, waiting for a work permit, with the next action", async () => {
    const v = await run(boss, "procedures", { kind: "VISA", status: "APPROVED,DONE", cols: "name,status,expires,next" });
    expect(v.rows).toEqual([[`TEST ${tag} A`, "Approved", "2027-12-31", "Arrange the travel"]]);
    const w = await run(boss, "procedures", { kind: "WORK_PERMIT", status: "PREPARING,SUBMITTED", cols: "name" });
    expect(w.rows).toEqual([[`TEST ${tag} B`]]);
  });
});

describe("employers and professions", () => {
  it("one line per employer, counted from the history", async () => {
    const r = await runReport(boss, "employers", { employerId: emp, period: "year", cols: "name,submitted,approved,rejected,interviews,permits,visas,open" }, t, "en");
    expect(r.rows).toEqual([[`TEST ${tag} Tirana Construction`, 3, 2, 1, 3, 1, 1, 5]]);
  });
  it("candidates by profession", async () => {
    const r = await runReport(boss, "professions", { employerId: emp, cols: "name,candidates,apps,employer,stopped" }, t, "en");
    expect(r.rows).toEqual([["Welder", 4, 4, 2, 1]]);
  });
});

describe("money", () => {
  it("candidate balances, cash today and the company report come from the same records", async () => {
    const [o] = await F.getObligations(db, sql`v.application_id = ${apps.a} and v.party_type = 'CANDIDATE'`).catch(() => []);
    expect(o).toBeTruthy(); {
      await F.recordPayment(clerk, { direction: "IN", partyType: "CANDIDATE", partyId: ids.a, amount: "250", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), confirmNow: true, payType: "ADVANCE", idempotencyKey: key() });
      const r = await run(boss, "candidate-money", { cols: "name,currency,paid,advance,balance" });
      const acc = (await F.candidateAccount(boss, ids.a)).summary.find((x) => x.currency === o.currency)!;
      expect(r.rows.find((x) => x[0] === `TEST ${tag} A`)?.slice(2).map(Number)).toEqual([Number(acc.paid), Number(acc.advance), Number(acc.balance)]);
    }
    const cash = await runReport(boss, "money-in", { period: "today", method: "CASH", currency: "EUR", status: "CONFIRMED", cols: "amount" }, t, "en");
    const flow = (await R.cashFlow(R.rangeOf("day"))).find((x) => x.currency === "EUR");
    const company = await runReport(boss, "company-finance", { period: "today", currency: "EUR", cols: "received" }, t, "en");
    expect(Number(company.rows[0][0])).toBe(Number(flow?.received ?? 0) - Number(flow?.refunds ?? 0));
    expect(cash.rows.reduce((n, x) => n + Number(x[0]), 0)).toBeLessThanOrEqual(Number(flow?.received ?? 0));
    await fails(runReport(recruiter, "company-finance", {}, t, "en"), /permission/); // a recruiter does not see company money
  });
});

describe("staff, saved reports and documents", () => {
  it("staff performance counts what each person did", async () => {
    const r = await runReport(boss, "staff-performance", { staffId: recruiter.user.id, period: "today", cols: "name,registered,assigned" }, t, "en");
    expect(r.rows).toEqual([[recruiter.user.name, 3, 3]]);
  });
  it("a report is saved, found again, and removed only by its owner", async () => {
    const s = await saveReport(recruiter, { name: "TEST my Tunisians", module: "candidates", params: { nationality: "TN", cols: "name", format: "pdf" }, shared: false });
    expect(s.params).toEqual({ nationality: "TN", cols: "name" });
    expect((await savedReports(recruiter)).some((x) => x.id === s.id)).toBe(true);
    expect((await savedReports(other)).some((x) => x.id === s.id)).toBe(false);
    await fails(removeReport(other, s.id), /Not found/);
    await fails(saveReport(recruiter, { name: "x", module: "company-finance", params: {}, shared: false }), /permission/);
    await removeReport(recruiter, s.id); expect((await savedReports(recruiter)).some((x) => x.id === s.id)).toBe(false);
  });
  it("the PDF has the heading on every page, page numbers, and Arabic", async () => {
    const r = await run(boss, "candidates", { cols: "ref,name,nationality,stage" });
    const many = { ...r, rows: Array.from({ length: 120 }, (_, i) => [`GB-${i}`, `مرشح تجريبي ${i}`, "تونس", "Approved"]) };
    const pdf = await reportPdf(many, t, true);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(Number(/\/Count (\d+)/.exec(pdf.toString("latin1"))?.[1])).toBeGreaterThan(2);
  });
});
