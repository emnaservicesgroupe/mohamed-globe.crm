import { createServer, type Server } from "node:http";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => jar.set(k, v), delete: (k: string) => jar.delete(k) }),
  headers: async () => new Headers({ "x-real-ip": "10.0.0.9", "user-agent": "test" }),
}));

import { db, s } from "@/db";
import { iso2, parseMrz } from "@/lib/mrz";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/perms";
import * as Auth from "@/server/auth";
import { chat, intake, mergeDocuments, testAi } from "@/server/ai";
import { requestJob, saveBusiness, saveJob } from "@/server/business";
import { contextFor, getSecret, hashPassword, randomToken, saveSetting, sha256, totpCodeForTest, type Ctx } from "@/server/core";
import { documentForReader, readStored, reviewDocument, storeFile, uploadDocument, verifyStorage } from "@/server/files";
import * as F from "@/server/finance";
import { audience, captured, confirmCampaign, runCampaign, saveCampaign, testCampaign, unsubscribe } from "@/server/mail";
import { HIDDEN } from "@/lib/labels";
import { createApplication, createCandidate, listCandidates, updateCandidate, type Candidate } from "@/server/people";
import * as Share from "@/server/sharing";
import { callTool, decideAction, TOOLS, toolsFor, waitingActions } from "@/server/tools";
import { POST as mcp } from "@/app/api/mcp/route";
import { account, fails, key, user } from "./helpers";
import { today } from "@/server/core";

const JPG = (x = "a") => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`picture ${x}`)]), PDF = (x = "a") => Buffer.from(`%PDF-1.4 ${x}`), MP4 = (x = "a") => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftypisom video ${x}`)]);
let boss: Ctx, rec: Ctx, rec2: Ctx, reception: Ctx, agencyId: string, agencyId2: string, agent: Ctx, agent2: Ctx, employerId: string, kid: Candidate;
beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); rec = await user("RECRUITER"); rec2 = await user("RECRUITER"); reception = await user("RECEPTION");
  agencyId = (await saveBusiness(boss, "agencies", { name: "TEST Agency A" })).id; agencyId2 = (await saveBusiness(boss, "agencies", { name: "TEST Agency B" })).id; employerId = (await saveBusiness(boss, "employers", { name: "TEST Employer S" })).id;
  agent = await user("AGENCY_USER", { agencyId }); agent2 = await user("AGENCY_USER", { agencyId: agencyId2 });
  kid = await createCandidate(rec, { firstName: "Secret", lastName: "Person", nationality: "TN", phone: "+216 55 111 222", email: "secret@example.test", passportNo: "SECRET123", notes: "INTERNAL NOTE", shareConsent: true, skills: ["Grill"] });
});

describe("sign-in", () => {
  const password = "correct-horse-77";
  it("accepts the right password, gives the same answer for a wrong one and an unknown person, and signs out", async () => {
    const u = await user("RECRUITER", { email: "login@example.test", passwordHash: await hashPassword(password) });
    const a = await Auth.login("login@example.test", "wrong-password-1").catch((e) => e.code), b = await Auth.login("nobody@example.test", "wrong-password-1").catch((e) => e.code);
    expect(a).toBe(b); expect(jar.size).toBe(0);
    expect(await Auth.login(" LOGIN@example.test ", password)).toBe("ok");
    const token = jar.get(Auth.COOKIE)!, [ses] = await db.select().from(s.sessions).where(eq(s.sessions.userId, u.user.id)); expect(ses.tokenHash).toBe(sha256(token)); expect(ses.tokenHash).not.toBe(token);
    await Auth.logout(); expect(await db.select().from(s.sessions).where(eq(s.sessions.userId, u.user.id))).toEqual([]);
  });
  it("stops guessing after eight tries, even with the right password afterwards", async () => {
    await user("RECRUITER", { email: "guess@example.test", passwordHash: await hashPassword(password) });
    for (let i = 0; i < 8; i++) await Auth.login("guess@example.test", "wrong-password-1").catch(() => null);
    await fails(Auth.login("guess@example.test", password), /too many/i);
  });
  it("two-step sign-in: no session before the code, and a code works once", async () => {
    const u = await user("RECRUITER", { email: "two@example.test", passwordHash: await hashPassword(password) }), { secret } = await Auth.startTotp(u);
    const fresh = async () => contextFor((await db.select().from(s.users).where(eq(s.users.id, u.user.id)))[0]);
    const [raw] = await db.select().from(s.users).where(eq(s.users.id, u.user.id)); expect(raw.totpSecretEnc).not.toContain(secret);
    await Auth.finishTotp(await fresh(), totpCodeForTest(secret, Date.now() - 30_000));
    expect(await Auth.login("two@example.test", password)).toBe("mfa"); expect(await Auth.currentCtx()).toBeNull();
    const code = totpCodeForTest(secret); await Auth.loginCode(code); const c = jar.get(Auth.COOKIE);
    expect((await db.select().from(s.sessions).where(eq(s.sessions.tokenHash, sha256(c!))))[0].mfaPending).toBe(false);
    await Auth.login("two@example.test", password); await fails(Auth.loginCode(code), /not correct/); jar.clear();
  });
  it("disabling a person ends the sessions and access keys; a manager cannot raise anybody above himself", async () => {
    const u = await user("RECRUITER", { email: "gone@example.test", passwordHash: await hashPassword(password) }); await Auth.login("gone@example.test", password);
    await db.insert(s.apiTokens).values({ userId: u.user.id, name: "x", tokenHash: sha256("gone-token"), tools: [], expiresAt: new Date(Date.now() + 1e6) });
    await Auth.setUserStatus(boss, u.user.id, "DISABLED"); expect(await db.select().from(s.sessions).where(eq(s.sessions.userId, u.user.id))).toEqual([]); jar.clear();
    const hr = await user("HR_MANAGER", { permsExtra: ["staff.manage"] });
    await fails(Auth.saveUser(hr, { name: "New Boss", email: "nb@example.test", role: "SUPER_ADMIN" }, undefined, "long-password-12"), /Super Admin/);
    await fails(Auth.saveUser(hr, { name: "Clerk", email: "cl@example.test", role: "RECRUITER", permsExtra: ["finance.price"] }, undefined, "long-password-12"), /do not have/);
    await fails(Auth.saveRolePermissions(hr, "RECRUITER", ["finance.price"]), /Super Admin/);
    await fails(Auth.saveUser(boss, { name: "Weak", email: "weak@example.test", role: "RECRUITER" }, undefined, "short"), /password/i);
  });
  it("only the Super Admin may set prices by default", () => { for (const [r, p] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) expect(p.includes("finance.price")).toBe(r === "SUPER_ADMIN"); });
});

describe("who sees which candidate", () => {
  it("a recruiter, an agency and a candidate see only their own people", async () => {
    const own = await createCandidate(agent, { firstName: "Agency", lastName: "Kid", notes: "try", assignedTo: rec.user.id, passportVerified: true, agencyId: agencyId2 }, { draft: "AGENCY" });
    expect([own.agencyId, own.status, own.notes, own.assignedTo, own.passportVerified]).toEqual([agencyId, "DRAFT", null, null, false]);
    expect((await listCandidates(agent, { status: "DRAFT" })).list.map((x) => x.k.id)).toEqual([own.id]); expect((await listCandidates(agent2, { status: "DRAFT" })).total).toBe(0);
    expect((await listCandidates(rec2, {})).list.some((x) => x.k.id === kid.id)).toBe(false); expect((await listCandidates(rec, {})).list.some((x) => x.k.id === kid.id)).toBe(true);
    await fails(F.candidateAccount(agent2, own.id), /Not found/); await fails(F.partyAccount(agent2, "AGENCY", agencyId), /Not found/);
    const e = await updateCandidate(agent, own.id, { firstName: "Corrected", notes: "x", assignedTo: rec.user.id }); expect([e.firstName, e.notes, e.assignedTo]).toEqual(["Corrected", null, null]);
    await fails(updateCandidate(agent2, own.id, { firstName: "Stolen" }), /Not found/);
    await db.update(s.candidates).set({ status: "ACTIVE" }).where(eq(s.candidates.id, own.id)); await fails(updateCandidate(agent, own.id, { firstName: "Late" }), /permission/);
    const self = await user("CANDIDATE_USER", { candidateId: own.id }); expect((await listCandidates(self, {})).total).toBe(1); await fails(createCandidate(self, { firstName: "No" }), /permission/);
  });
  it("a hidden passport number stays stored when somebody who may not see it saves the file", async () => {
    const k = await createCandidate(boss, { firstName: "Hidden", passportNo: "HID 778899" }), desk = await user("COMMERCIAL_MANAGER");
    const after = await updateCandidate(desk, k.id, { passportNo: HIDDEN, city: "Durres" }); expect([after.passportNo, after.city]).toEqual([k.passportNo, "Durres"]);
    await fails(updateCandidate(desk, k.id, { passportNo: `${HIDDEN}9` }), /complete passport number/);
  });
  it("a passport that exists elsewhere is refused without showing whose it is", async () => {
    const e = await createCandidate(agent2, { firstName: "Copy", passportNo: "secret-123" }, { draft: "AGENCY" }).catch((x) => x); expect(e.code).toBe("This person is already registered. The manager was informed"); expect(JSON.stringify(e.vars ?? {})).not.toContain("GB-");
  });
  it("an employer account can ask for workers only for its own company", async () => {
    const em = await user("EMPLOYER_USER", { employerId }), j = await requestJob(em, { title: "TEST Cooks", destination: "IT", workers: 2, status: "OPEN", employerId: key() });
    expect([j.employerId, j.status]).toEqual([employerId, "REQUESTED"]); await fails(saveJob(em, { title: "x y", destination: "IT", employerId }), /permission/); await fails(requestJob(agent, { title: "TEST", destination: "IT" }), /permission/);
  });
});

describe("files", () => {
  it("the content decides the type, not the name; files are stored with a fingerprint and checked", async () => {
    const t = { ownerType: "CANDIDATE" as const, ownerId: kid.id, candidateId: kid.id };
    await fails(uploadDocument(rec, { ...t, category: "PASSPORT" }, { name: "passport.pdf", data: Buffer.from("<html><script>alert(1)</script>") }), /Only PDF/);
    await fails(uploadDocument(rec, { ...t, category: "INTRO_VIDEO" }, { name: "v.mp4", data: JPG() }), /videos/);
    const d = await uploadDocument(rec, { ...t, category: "PASSPORT" }, { name: "../../evil\n.pdf", data: PDF("pass") }); expect(d.fileName).not.toMatch(/[/\\\n]/); expect((await readStored(d)).equals(PDF("pass"))).toBe(true);
    await fails(uploadDocument(rec, { ...t, category: "PASSPORT" }, { name: "again.pdf", data: PDF("pass") }), /already here/);
    await fails(documentForReader(rec2, d.id), /Not found/); await fails(documentForReader(agent, d.id), /Not found/);
    const com = await user("COMMERCIAL_MANAGER"); await fails(documentForReader(com, d.id), /permission/); await fails(documentForReader(reception, d.id), /Not found/);
    const dir = process.env.FILES_DIR!, bad = await uploadDocument(rec, { ...t, category: "OTHER" }, { name: "x.pdf", data: PDF("to damage") }); writeFileSync(path.join(dir, bad.storageKey), "changed");
    await fails(readStored(bad), /damaged/); const v = await verifyStorage(boss); expect(v.bad.map((x) => x.id)).toEqual([bad.id]); expect(readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith(".part"))).toBe(false);
    rmSync(path.join(dir, bad.storageKey)); await fails(readStored(bad), /missing/);
    await fails(Promise.resolve(db.delete(s.documents).where(eq(s.documents.id, d.id))), /.+/);
  });
});

describe("employer link", () => {
  const ask = (over: object = {}) => ({ title: "TEST list", employerId, contactName: "TEST Contact", contactEmail: "boss@employer.test", candidateIds: [kid.id], ...over });
  it("shows only the permitted fields and only approved photo and videos", async () => {
    const t = { ownerType: "CANDIDATE" as const, ownerId: kid.id, candidateId: kid.id }, photo = await uploadDocument(rec, { ...t, category: "PHOTO" }, { name: "p.jpg", data: JPG("p") }), vid = await uploadDocument(rec, { ...t, category: "INTRO_VIDEO" }, { name: "v.mp4", data: MP4("v") });
    await reviewDocument(boss, photo.id, "APPROVED");
    const { token } = await Share.createShareLink(boss, ask()), l = await Share.linkByToken(token), [v] = await Share.employerView(l), text = JSON.stringify(v);
    for (const secret of ["Person", "55 111", "secret@", "SECRET", "INTERNAL", "passport", "phone", "email", "notes"]) expect(text).not.toContain(secret);
    expect(v.name).toBe("Secret P."); expect(v.photo).toBe(photo.id); expect(v.introVideo).toBeNull();
    const [pass] = await db.select().from(s.documents).where(and(eq(s.documents.candidateId, kid.id), eq(s.documents.category, "PASSPORT")));
    await fails(Share.employerFile(l, vid.id), /Not found/); await fails(Share.employerFile(l, pass.id), /Not found/);
    await reviewDocument(boss, vid.id, "APPROVED"); expect((await Share.employerFile(l, vid.id)).id).toBe(vid.id);
    const stranger = await createCandidate(boss, { firstName: "Other", shareConsent: true }), sp = await uploadDocument(boss, { ownerType: "CANDIDATE", ownerId: stranger.id, candidateId: stranger.id, category: "PHOTO" }, { name: "o.jpg", data: JPG("o") }); await reviewDocument(boss, sp.id, "APPROVED"); await fails(Share.employerFile(l, sp.id), /Not found/);
    await fails(Share.submitDecision(l, { candidateId: stranger.id, decision: "APPROVED", reviewerName: "Giulia" }), /Not found/);
    await updateCandidate(boss, kid.id, { shareConsent: false }); expect(await Share.employerView(l)).toEqual([]); await fails(Share.employerFile(l, photo.id), /Not found/); await updateCandidate(boss, kid.id, { shareConsent: true });
  });
  it("needs consent, dies when stopped or expired, and the address cannot be read from the database", async () => {
    const no = await createCandidate(boss, { firstName: "Noconsent" }); await fails(Share.createShareLink(boss, ask({ candidateIds: [no.id] })), /did not agree/); await fails(Share.createShareLink(rec, ask()), /permission/);
    const { token, link } = await Share.createShareLink(boss, ask()); expect(token.length).toBeGreaterThanOrEqual(43); expect(JSON.stringify(link)).not.toContain(token);
    await fails(Share.linkByToken(randomToken(32)), /Not found/); await Share.revokeLink(boss, link.id); await fails(Share.linkByToken(token), /Not found/);
    const b = await Share.createShareLink(boss, ask()); await db.update(s.shareLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.shareLinks.id, b.link.id)); await fails(Share.gate(b.token), /Not found/);
  });
  it("password and e-mail code are both required when chosen, and guessing is limited", async () => {
    const { token, link } = await Share.createShareLink(boss, ask({ password: "marble-9", requireOtp: true }));
    let g = await Share.gate(token); expect([g.ok, g.needPassword]).toEqual([false, true]); await fails(Share.openGate(token, "wrong-1", "ip1"), /not correct/);
    const o = await Share.openGate(token, "marble-9", "ip1"); g = await Share.gate(token, o.cookie); expect([g.ok, g.needOtp]).toEqual([false, true]);
    await fails(Share.checkOtp(token, o.cookie, o.otp === "000000" ? "111111" : "000000"), /not correct/); await Share.checkOtp(token, o.cookie, o.otp!); expect((await Share.gate(token, o.cookie)).ok).toBe(true);
    const other = await Share.createShareLink(boss, ask({ password: "marble-9" })); expect((await Share.gate(other.token, o.cookie)).ok).toBe(false);
    const p = await Share.openGate(token, "marble-9", "ip2"); for (let i = 0; i < 5; i++) await Share.checkOtp(token, p.cookie, "abc").catch(() => null); await fails(Share.checkOtp(token, p.cookie, p.otp!), /expired/);
    for (let i = 0; i < 10; i++) await Share.openGate(token, "bad-pass", "ip3").catch(() => null); await fails(Share.openGate(token, "marble-9", "ip3"), /too many/i); expect(link.passwordHash).not.toContain("marble");
  });
  it("the answer moves the candidate's own application, once, and informs the employee", async () => {
    const k = await createCandidate(rec, { firstName: "Decide", shareConsent: true }), a = await createApplication(rec, k.id, { destination: "IT", employerId }), { token } = await Share.createShareLink(boss, ask({ candidateIds: [k.id] })), l = await Share.linkByToken(token), stage = async () => (await db.select().from(s.applications).where(eq(s.applications.id, a.id)))[0].stage;
    expect(await stage()).toBe("SUBMITTED"); const d = { candidateId: k.id, decision: "APPROVED", reviewerName: "TEST Giulia" }; await Share.submitDecision(l, d); await Share.submitDecision(l, d); expect(await stage()).toBe("EMPLOYER_APPROVED");
    expect((await db.select().from(s.employerReviews).where(eq(s.employerReviews.candidateId, k.id))).length).toBe(1); expect((await Share.reviewQueue(rec)).some((x) => x.k.id === k.id)).toBe(true); expect((await Share.reviewQueue(rec2)).some((x) => x.k.id === k.id)).toBe(false);
  });
});

describe("e-mail campaign", () => {
  it("only people who agreed, exact count, a test first, one message each, and never twice", async () => {
    const add = (n: string, o: object) => createCandidate(boss, { firstName: n, nationality: "NP", ...o });
    const ok = await add("Ali", { email: "ali@p.test", emailConsent: true, preferredLocale: "fr" }); await add("Dup", { email: "ALI2@p.test", emailConsent: true }); await add("No", { email: "no@p.test" }); await add("Mail", { emailConsent: true });
    const gone = await add("Gone", { email: "gone@p.test", emailConsent: true }); await unsubscribe(gone.unsubToken);
    const a = await audience(boss, { nationality: "NP" }); expect([a.matched, a.eligible.length, a.noEmail, a.noConsent + a.unsubscribed]).toEqual([5, 2, 1, 2]);
    const p = await saveCampaign(boss, { name: "TEST NY", filter: { nationality: "NP" }, content: { en: { subject: "Happy New Year {{first_name}}", body: "Hi {{first_name}} {{reference}}" }, fr: { subject: "Bonne année {{first_name}}", body: "Bonjour {{first_name}}" } } });
    await fails(confirmCampaign(boss, p.id, 2), /test first/); await testCampaign(boss, p.id, "me@p.test"); await fails(confirmCampaign(boss, p.id, 3), /list changed/); await fails(confirmCampaign(rec, p.id, 2), /permission/);
    captured.length = 0; await confirmCampaign(boss, p.id, 2); await fails(confirmCampaign(boss, p.id, 2), /already sent/); await Promise.all([runCampaign(p.id, 0), runCampaign(p.id, 0)]); await runCampaign(p.id, 0);
    expect(captured.map((x) => x.to).sort()).toEqual(["ALI2@p.test", "ali@p.test"]); const fr = captured.find((x) => x.to === "ali@p.test")!; expect(fr.subject).toBe("Bonne année Ali"); expect(fr.headers["List-Unsubscribe"]).toContain(ok.unsubToken);
  });
});

describe("assistant and MCP", () => {
  let srv: Server, reply: (body: Record<string, unknown>, n: number) => object; const seen: { headers: Record<string, unknown>; body: Record<string, unknown>; url: string }[] = [];
  beforeAll(async () => {
    srv = createServer((q, r) => { let b = ""; q.on("data", (x) => (b += x)).on("end", () => { const body = JSON.parse(b); seen.push({ headers: q.headers, body, url: q.url! }); r.setHeader("content-type", "application/json"); r.end(JSON.stringify(reply(body, seen.length))); }); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); process.env.AI_TEST_URL = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  });
  afterAll(() => { delete process.env.AI_TEST_URL; srv.close(); });
  const say = (text: string) => ({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } });
  const setup = (over: object = {}) => saveSetting(boss, "ai", { enabled: true, provider: "anthropic", model: "claude-opus-5-5", dailyLimit: 200, readDocuments: true, ...over }, "sk-test-SECRETKEY");

  it("without a key it says so; the key is stored encrypted", async () => {
    await fails(chat(boss, [{ role: "user", text: "hi" }]), /not set up/); await setup();
    const [r] = await db.select().from(s.settings).where(eq(s.settings.key, "ai")); expect(JSON.stringify(r)).not.toContain("SECRETKEY"); expect(await getSecret("ai")).toBe("sk-test-SECRETKEY");
    expect(JSON.stringify(await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, "ai")))).not.toContain("SECRETKEY");
    reply = () => say("OK"); expect(await testAi(boss)).toBe("OK"); await fails(testAi(rec), /permission/);
  });
  it("uses a tool, prepares an important action, and nothing happens before the person confirms", async () => {
    const k = await createCandidate(rec, { firstName: "Stagey" }), a = await createApplication(rec, k.id, { destination: "IT" }); seen.length = 0;
    reply = (_b, n) => (n === 1 ? { ...say(""), content: [{ type: "tool_use", id: "t1", name: "move_stage", input: { application_id: a.id, stage: "READY" } }], stop_reason: "tool_use" } : say("Please confirm."));
    const r = await chat(rec, [{ role: "user", text: "move it" }]); expect(r.waiting.length).toBe(1); const stage = async () => (await db.select().from(s.applications).where(eq(s.applications.id, a.id)))[0].stage; expect(await stage()).toBe("NEW");
    expect((seen[0].body.tools as { name: string }[]).map((t) => t.name)).not.toContain("finance_summary"); expect(JSON.stringify(seen[1].body.messages)).toContain("WAITING_FOR_CONFIRMATION");
    await fails(decideAction(rec2, r.waiting[0].id, true), /already handled/); await decideAction(rec, r.waiting[0].id, true); expect(await stage()).toBe("READY"); await fails(decideAction(rec, r.waiting[0].id, true), /already handled/); expect(await waitingActions(rec)).toEqual([]);
  });
  it("the same works with the other provider", async () => {
    await setup({ provider: "openai", model: "gpt-test" }); seen.length = 0;
    reply = (_b, n) => ({ choices: [n === 1 ? { finish_reason: "tool_calls", message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "list_stages", arguments: "{}" } }] } } : { finish_reason: "stop", message: { content: "21 stages" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    expect((await chat(rec, [{ role: "user", text: "stages?" }])).text).toBe("21 stages"); expect(seen[0].url).toBe("/v1/chat/completions"); expect(seen[0].headers.authorization).toBe("Bearer sk-test-SECRETKEY"); await setup();
  });
  it("no tool can confirm money, issue invoices, send campaigns, delete or run SQL, and permissions are the person's own", async () => {
    expect(TOOLS.map((t) => t.name).filter((n) => /confirm|invoice|campaign|delete|sql|remove|publish/.test(n))).toEqual([]);
    expect(toolsFor(agent)).toEqual([]); expect((await callTool(rec, "ASSISTANT", "finance_summary", { period: "month" })).ok).toBe(false); expect((await callTool(rec2, "ASSISTANT", "get_candidate", { candidate_id: kid.id })).ok).toBe(false);
    const g = await callTool(rec, "ASSISTANT", "get_candidate", { candidate_id: kid.id }); expect(g.ok).toBe(true); expect(JSON.stringify(g.data)).not.toContain("SECRET123");
    const pay = await callTool(rec, "ASSISTANT", "record_payment", { candidate_id: kid.id, amount: "50", currency: "EUR", method: "CASH", account_name: "Cash box EUR", paid_on: today() }); await decideAction(rec, pay.waiting!.id, true);
    expect((await db.select().from(s.payments).where(eq(s.payments.partyId, kid.id))).map((p) => p.status)).toEqual(["PENDING"]); void account;
  });
  it("MCP: needs a valid key, offers only the allowed tools, and writes every call down", async () => {
    const token = `gbk_${randomToken(32)}`, [t] = await db.insert(s.apiTokens).values({ userId: rec.user.id, name: "Claude", tokenHash: sha256(token), tools: ["search_candidates", "move_stage"], expiresAt: new Date(Date.now() + 1e6) }).returning();
    const call = async (method: string, params: object = {}, key = token, extra: Record<string, string> = {}) => { const r = await mcp(new Request("http://localhost:3200/api/mcp", { method: "POST", headers: { host: "localhost:3200", authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...extra }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })); return { status: r.status, body: await r.json().catch(() => null) }; };
    expect((await call("tools/list", {}, "wrong")).status).toBe(401); expect((await call("tools/list", {}, token, { origin: "https://evil.example" })).status).toBe(403);
    const list = await call("tools/list"); expect(list.body.result.tools.map((x: { name: string }) => x.name).sort()).toEqual(["move_stage", "search_candidates"]);
    const found = await call("tools/call", { name: "search_candidates", arguments: { text: "Secret" } }); expect(found.body.result.content[0].text).toContain(kid.ref);
    expect((await call("tools/call", { name: "add_note", arguments: { candidate_id: kid.id, text: "x" } })).body.result.isError).toBe(true);
    expect((await db.select().from(s.toolLogs).where(and(eq(s.toolLogs.source, "MCP"), eq(s.toolLogs.userId, rec.user.id)))).length).toBe(2);
    await db.update(s.apiTokens).set({ revokedAt: new Date() }).where(eq(s.apiTokens.id, t.id)); expect((await call("tools/list")).status).toBe(401);
  });

  const L1 = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", L2 = "L898902C36UTO7408122F1204159ZE184226B<<<<<10";
  const doc = (fields: [string, string, string?][], over: object = {}) => ({ document_type: "PASSPORT", readable: true, problems: [], mrz: [L1, L2], fields: fields.map(([name, value, confidence = "HIGH"]) => ({ name, value, confidence })), ...over }) as Parameters<typeof mergeDocuments>[0][number]["r"];
  it("checks the machine lines of a passport and reports a difference", () => {
    const m = parseMrz([L1, L2])!; expect([m.valid, m.passportNo, m.dateOfBirth, m.expiresOn, m.gender]).toEqual([true, "L898902C3", "1974-08-12", "2012-04-15", "FEMALE"]); expect(parseMrz([L1, L2.replace("740812", "740813")])!.failed).toContain("date of birth"); expect(iso2("TUN")).toBe("TN");
    const x = mergeDocuments([{ name: "p.jpg", r: doc([["passportNo", "L898902C8"], ["firstName", "Anna"]]) }]); expect(x.fields.passportNo).toMatchObject({ value: "L898902C3", confidence: "LOW", check: "MRZ_DIFFERENT" }); expect(x.conflicts[0]).toContain("passportNo");
    const none = mergeDocuments([{ name: "p.jpg", r: doc([["passportIssuedOn", "2020-01-01"], ["firstName", "Anna"]], { mrz: [] }) }]); expect(none.fields.passportExpiresOn).toBeUndefined(); // an expiry date is never worked out
  });
  it("turns documents into a draft that a person must accept, and never makes the same passport twice", async () => {
    const read = doc([["firstName", "Anna"], ["lastName", "Eriksson"], ["nationality", "TN"], ["email", "not-an-email"], ["passportIssuedOn", "someday"]]); reply = () => say(JSON.stringify(read));
    await fails(intake(reception, [{ name: "p.jpg", data: JPG("x1") }]), /permission/);
    const r = await intake(rec, [{ name: "p.jpg", data: JPG("x1") }, { name: "v.mp4", data: MP4("x1") }, { name: "bad.exe", data: Buffer.from("MZ") }]); expect(r.candidate).toMatchObject({ status: "DRAFT", draftOrigin: "AI", passportNo: "L898902C3", passportExpiresOn: "2012-04-15", email: null, passportIssuedOn: null, passportVerified: false }); expect(r.filed).toBe(2); expect(r.dropped).toEqual(expect.arrayContaining(["email", "passportIssuedOn"]));
    const again = await intake(rec, [{ name: "p2.jpg", data: JPG("x2") }], true); expect(again.candidate).toBeNull(); expect(again.duplicates[0].strong).toBe(true);
    await setup({ readDocuments: false }); await fails(intake(rec, [{ name: "p.jpg", data: JPG("x3") }]), /switched off/); await setup();
  });
  it("says clearly when the provider refuses, and stops at the daily limit", async () => {
    reply = () => ({ ...say(""), stop_reason: "refusal", content: [] }); await fails(chat(rec, [{ role: "user", text: "x" }]), /declined/); await setup({ dailyLimit: 1 }); await fails(chat(rec, [{ role: "user", text: "x" }]), /limit is reached/);
  });
});
void storeFile;
