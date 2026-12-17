// The Albanian I-Form: answers from the profile, the documents and the extra I-Form answers; the PDF with the photo.
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import type { Ctx } from "@/server/core";
import { uploadDocument } from "@/server/files";
import { iformItems, iformMissing, iformSheet, saveIForm } from "@/server/iform";
import { iformPdf } from "@/server/pdf";
import { createCandidate } from "@/server/people";
import { fails, user } from "./helpers";

// A real 1 × 1 PNG, so the PDF really embeds a picture.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = (x: string) => Buffer.from(`%PDF-1.4 ${x}`);
let boss: Ctx, reception: Ctx, kid = "";
const answer = (items: ReturnType<typeof iformItems>, no: string, i = 0) => items.find((x) => x.no === no)!.rows[i].a;

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); reception = await user("RECEPTION");
  const k = await createCandidate(boss, { firstName: "TEST", secondName: "Ali", lastName: "Iform", fatherName: "TEST Father", motherName: "TEST Mother", phone: "+216 20 000 001", email: "test.iform@example.com", address: "TEST street 1", city: "Sfax", residenceCountry: "TN", nationality: "TN", children: 2, maritalStatus: "MARRIED", dateOfBirth: "1990-04-02", placeOfBirth: "Sfax" });
  kid = k.id;
});

describe("I-Form", () => {
  it("fills what the profile holds and leaves the rest empty, guessing nothing", async () => {
    const items = iformItems(await iformSheet(boss, kid));
    expect(answer(items, "1")).toBe("TEST Ali / Iform");
    expect(answer(items, "5")).toBe("TEST Father");
    expect(answer(items, "6")).toBe("TEST Mother");
    expect(answer(items, "8")).toBe("2");
    expect(answer(items, "9")).toBe("TEST street 1, Sfax, Tunisia");
    expect(answer(items, "12")).toBe("test.iform@example.com");
    for (const no of ["2", "10", "13", "15", "16", "17"]) expect(answer(items, no)).toBeNull();
    expect(iformMissing(items).length).toBeGreaterThan(10);
  });

  it("refuses wrong dates and keeps two people from overwriting each other", async () => {
    await fails(saveIForm(boss, kid, { visas: [{ country: "IT", issuedOn: "2025-05-01", expiresOn: "2025-04-01" }] }, 0), /expiry date is before/);
    await fails(saveIForm(boss, kid, { kids: [{ firstName: "TEST", birthDate: "2999-01-01" }] }, 0), /in the future/);
    await fails(saveIForm(reception, kid, { previousStays: "No" }, 0), /./);
    const row = await saveIForm(boss, kid, {
      previousStays: "No", albaniaEntries: "0", hadVisas: "1", visaRefused: "0",
      visas: [{ country: "IT", issuedOn: "2024-03-01", expiresOn: "2024-06-01" }, { country: "FR", issuedOn: "2025-01-10", expiresOn: "2025-02-10" }, { country: "", issuedOn: "", expiresOn: "" }],
      childrenInCare: "1", underageChildren: "2",
      kids: [{ lastName: "Iform", firstName: "TEST Sara", birthDate: "2015-07-01", gender: "FEMALE" }, { lastName: "Iform", firstName: "TEST Omar", birthDate: "2018-09-12", gender: "MALE" }],
      spouseFirstName: "TEST Amina", spouseLastName: "Iform", spouseBirthDate: "1992-01-20", spouseBirthPlace: "Sfax",
    }, 0);
    expect(row.version).toBe(1);
    expect(row.visas).toHaveLength(2);
    await fails(saveIForm(boss, kid, { previousStays: "Yes" }, 0), /Someone else changed/);
    const log = await db.select().from(s.auditLogs).where(and(eq(s.auditLogs.entityId, kid), eq(s.auditLogs.action, "IFORM_CHANGED")));
    expect(log).toHaveLength(1);
  });

  it("shows the visas, children, spouse and which scans are attached", async () => {
    await uploadDocument(boss, { ownerType: "CANDIDATE", ownerId: kid, candidateId: kid, category: "CV" }, { name: "cv.pdf", data: PDF("cv") });
    await uploadDocument(boss, { ownerType: "CANDIDATE", ownerId: kid, candidateId: kid, category: "PASSPORT_PHOTO" }, { name: "photo.png", data: PNG });
    const sh = await iformSheet(boss, kid), items = iformItems(sh);
    expect(sh.photo?.category).toBe("PASSPORT_PHOTO");
    expect(answer(items, "2")).toMatch(/^Attached: cv\.pdf/);
    expect(answer(items, "4", 1)).toMatch(/^Attached/);
    expect(answer(items, "3")).toBeNull();
    expect(answer(items, "11")).toBe("Italy / issued 01.03.2024 / expires 01.06.2024\nFrance / issued 10.01.2025 / expires 10.02.2025");
    expect(answer(items, "14", 1)).toBe("France");
    expect(answer(items, "15", 1)).toBe("2");
    expect(items.find((x) => x.no === "16")!.rows[0].table).toEqual([["Iform", "TEST Sara", "01.07.2015", "Female"], ["Iform", "TEST Omar", "12.09.2018", "Male"]]);
    expect(answer(items, "17", 2)).toBe("20.01.1992");
    expect(answer(items, "", 0)).toBe("0");
  });

  it("makes a PDF with the photo for staff allowed to open private documents, and writes it in the history", async () => {
    await fails(iformPdf(reception, kid), /./);
    const r = await iformPdf(boss, kid);
    expect(r.data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.data.includes(Buffer.from("/Subtype /Image"))).toBe(true);
    expect(r.name).toMatch(/^I-Form .+\.pdf$/);
    const log = await db.select().from(s.auditLogs).where(and(eq(s.auditLogs.entityId, kid), eq(s.auditLogs.action, "IFORM_PRINTED")));
    expect(log).toHaveLength(1);
  });

  it("says “No visas” and “Not applicable” instead of leaving obvious answers empty", async () => {
    const k = await createCandidate(boss, { firstName: "TEST", lastName: "Single", maritalStatus: "SINGLE", children: 0 });
    await saveIForm(boss, k.id, { hadVisas: "0", childrenInCare: "0" }, 0);
    const items = iformItems(await iformSheet(boss, k.id));
    expect(answer(items, "11")).toBe("No visas");
    expect(answer(items, "14")).toBe("No visas");
    expect(answer(items, "16")).toBe("No children");
    expect(answer(items, "17")).toBe("Not applicable (single)");
  });
});
