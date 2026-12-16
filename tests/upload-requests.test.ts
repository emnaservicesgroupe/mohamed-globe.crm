// "Ask the candidate": the personal upload link. The link is the only key; a new one stops the old one;
// only the documents asked for; files wait for review; staff without the right cannot send it.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, s } from "@/db";
import type { Ctx } from "@/server/core";
import { captured } from "@/server/mail";
import { createCandidate } from "@/server/people";
import { askCandidate, requestByToken, uploadByToken } from "@/server/requests";
import { fails, user } from "./helpers";

let boss: Ctx, clerk: Ctx, kid = "";
const pdf = (n: string) => ({ name: `${n}.pdf`, data: Buffer.from(`%PDF-1.4\n% test file ${n} ${Math.random()}\n%%EOF\n`) });
const tokenFrom = (text: string) => /\/u\/([\w-]{40,50})/.exec(text)![1];

beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); clerk = await user("ACCOUNTING");
  kid = (await createCandidate(boss, { firstName: "Asked", lastName: "Person", email: "asked.person@example.test", phone: "+355 69 111 2233" })).id;
});

describe("asking the candidate for missing documents", () => {
  it("sends one e-mail with a personal link, and keeps the message in the history without the link", async () => {
    const before = captured.length;
    const r = await askCandidate(boss, { candidateId: kid, channel: "EMAIL", locale: "en", categories: ["PASSPORT", "CV"], note: "Thank you" });
    expect(r.status).toBe("SENT"); expect(r.whatsapp).toBeNull();
    const mail = captured[captured.length - 1]; expect(captured.length).toBe(before + 1);
    expect(mail.to).toBe("asked.person@example.test"); expect(mail.text).toContain("Passport"); expect(mail.text).toContain("Thank you");
    const token = tokenFrom(mail.text), open = await requestByToken(token);
    expect(open.firstName).toBe("Asked"); expect(open.request.categories).toEqual(["PASSPORT", "CV"]);
    const [log] = await db.select().from(s.communications).where(eq(s.communications.candidateId, kid));
    expect(log.body).not.toContain(token); expect(log.body).toContain("personal upload link");
  });

  it("takes only what was asked, as waiting for review, and a new link stops the old one", async () => {
    const r1 = await askCandidate(boss, { candidateId: kid, channel: "EMAIL", locale: "fr", categories: ["CV"] }), t1 = tokenFrom(captured[captured.length - 1].text);
    expect(captured[captured.length - 1].text).toContain("Bonjour Asked");
    await fails(uploadByToken(t1, "PASSPORT", pdf("passport"), "1.1.1.1"), /not asked for/);
    const doc = await uploadByToken(t1, "CV", pdf("cv"), "1.1.1.1");
    expect(doc.status).toBe("PENDING"); expect(doc.candidateId).toBe(kid); expect(doc.uploadedBy).toBeNull();
    expect((await requestByToken(t1)).received.map((x) => x.category)).toEqual(["CV"]);
    const r2 = await askCandidate(boss, { candidateId: kid, channel: "WHATSAPP", locale: "ar", categories: ["PHOTO"] });
    expect(r2.whatsapp).toMatch(/^https:\/\/wa\.me\/355691112233\?text=/);
    await fails(requestByToken(t1), /Not found/);
    expect(r1.request.id).not.toBe(r2.request.id);
  });

  it("refuses wrong or old links and staff without the right", async () => {
    await fails(requestByToken("short"), /Not found/);
    await fails(requestByToken("x".repeat(43)), /Not found/);
    const [r] = await db.select().from(s.uploadRequests).where(eq(s.uploadRequests.candidateId, kid)).orderBy(s.uploadRequests.createdAt);
    await db.update(s.uploadRequests).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.uploadRequests.id, r.id));
    await fails(askCandidate(clerk, { candidateId: kid, channel: "WHATSAPP", locale: "en", categories: ["CV"] }), /permission|Not found/);
    await fails(askCandidate(boss, { candidateId: kid, channel: "EMAIL", locale: "en", categories: [] }), /at least one/);
    await fails(askCandidate(boss, { candidateId: kid, channel: "EMAIL", locale: "en", categories: ["AGREEMENT"] }), /./);
  });
});
