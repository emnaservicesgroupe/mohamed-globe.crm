// Recording an arrived visa: the file, the visa step and the stage move together, forward only.
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import type { Ctx } from "@/server/core";
import { createApplication, createCandidate, moveStage } from "@/server/people";
import { recordVisa } from "@/server/visa";
import { fails, user } from "./helpers";

const PDF = (x: string) => Buffer.from(`%PDF-1.4 visa ${x} ${Math.random()}`);
let boss: Ctx, reception: Ctx, app = "", kid = "";
const stage = async (id: string) => (await db.select().from(s.applications).where(eq(s.applications.id, id)))[0].stage;

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); reception = await user("RECEPTION");
  kid = (await createCandidate(boss, { firstName: "TEST", lastName: "Visa" })).id;
  app = (await createApplication(boss, kid, { destination: "AL" })).id;
});

describe("record the visa", () => {
  it("refuses wrong dates, staff without the right, and saves nothing then", async () => {
    await fails(recordVisa(boss, { applicationId: app, issuedOn: "2026-05-01", expiresOn: "2026-04-01" }, { name: "v.pdf", data: PDF("a") }), /expiry date is before/);
    await fails(recordVisa(boss, { applicationId: app, issuedOn: "2999-05-01", expiresOn: "2999-06-01" }, { name: "v.pdf", data: PDF("b") }), /in the future/);
    await fails(recordVisa(reception, { applicationId: app, issuedOn: "2026-01-01", expiresOn: "2026-12-31" }, { name: "v.pdf", data: PDF("c") }), /./);
    expect(await db.select().from(s.documents).where(and(eq(s.documents.candidateId, kid), eq(s.documents.category, "VISA")))).toHaveLength(0);
  });

  it("stores the file on the application, approves the visa step and moves the application to Visa Approved", async () => {
    const r = await recordVisa(boss, { applicationId: app, number: "AL-123456", issuedOn: "2026-11-01", expiresOn: "2027-11-01", note: "TEST" }, { name: "visa.pdf", data: PDF("d") });
    expect(r.moved).toBe(true);
    expect(await stage(app)).toBe("VISA_APPROVED");
    expect(r.doc).toMatchObject({ category: "VISA", candidateId: kid, applicationId: app });
    const [d] = await db.select().from(s.documents).where(eq(s.documents.id, r.doc.id));
    expect(d.status).toBe("APPROVED");
    const p = await db.select().from(s.procedures).where(and(eq(s.procedures.applicationId, app), eq(s.procedures.kind, "VISA")));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ status: "APPROVED", reference: "AL-123456", happensOn: "2026-11-01", expiresOn: "2027-11-01" });
    expect((await db.select().from(s.auditLogs).where(and(eq(s.auditLogs.entityId, app), eq(s.auditLogs.action, "VISA_RECORDED"))))).toHaveLength(1);
  });

  it("a second visa updates the same visa step and never moves the application back", async () => {
    await moveStage(boss, app, "TRAVEL");
    const r = await recordVisa(boss, { applicationId: app, number: "AL-999", issuedOn: "2026-11-05", expiresOn: "2027-11-05" }, { name: "visa2.pdf", data: PDF("e") });
    expect(r.moved).toBe(false);
    expect(await stage(app)).toBe("TRAVEL");
    const p = await db.select().from(s.procedures).where(and(eq(s.procedures.applicationId, app), eq(s.procedures.kind, "VISA")));
    expect(p).toHaveLength(1); expect(p[0].reference).toBe("AL-999");
  });

  it("a closed application takes no visa", async () => {
    const a2 = (await createApplication(boss, kid, { destination: "IT" })).id;
    await moveStage(boss, a2, "CANCELLED", "TEST closed");
    await fails(recordVisa(boss, { applicationId: a2, issuedOn: "2026-11-01", expiresOn: "2027-11-01" }, { name: "v.pdf", data: PDF("f") }), /closed/);
  });
});
