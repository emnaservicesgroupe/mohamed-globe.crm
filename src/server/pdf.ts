import path from "node:path";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { db, s } from "@/db";
import type { T } from "@/i18n/core";
import * as L from "@/lib/labels";
import { add, fmt } from "@/lib/money";
import { can, company, forbidden, type Ctx } from "./core";
import { readStored } from "./files";
import { invoiceDetail, paymentDetail } from "./finance";
import { iformItems, iformMissing, iformOpened, iformSheet } from "./iform";
import type { Table } from "./lists";
import type { ReportOut } from "./report-engine";

const root = /* turbopackIgnore: true */ process.cwd(), NAVY = "#0A2342", GOLD = "#BF9646", MUTE = "#5A6B80", LINE = "#DCE5EF";
type Doc = PDFKit.PDFDocument;
const AR = /[؀-ۿݐ-ݿࢠ-ࣿ]/;
const FLIP: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "«": "»", "»": "«" }, GAP = "\u00a0";
/** One line of mixed text in the order it is drawn, left to right. The font already draws an Arabic run right to left, so the words of a run stay together. */
function lineOrder(words: string[], rightToLeft: boolean) {
  const groups: { ar: boolean; w: string[] }[] = [];
  for (const w of words) { const ar = AR.test(w), g = groups.at(-1); if (g && g.ar === ar) g.w.push(w); else groups.push({ ar, w: [w] }); }
  if (rightToLeft) groups.reverse();
  // The space after an Arabic run is drawn on its left side, so the run needs a second one before the next word.
  return groups.map((g, i) => (g.ar ? `${g.w.join(GAP).replace(/[()[\]«»]/g, (ch) => FLIP[ch])}${i < groups.length - 1 ? " " : ""}` : g.w.join(" "))).join(" ");
}
/** Arabic needs its own line breaking: PDF places words left to right, which would turn a right-to-left sentence around. */
function ordered(doc: Doc, v: string, width: number) {
  if (!AR.test(v)) return v;
  return v.split("\n").flatMap((par) => {
    if (!AR.test(par)) return [par];
    const rightToLeft = AR.test(par.match(/\p{L}/u)?.[0] ?? ""), out: string[] = []; let line: string[] = [];
    for (const w of par.split(/\s+/).filter(Boolean)) { if (line.length && doc.widthOfString(lineOrder([...line, w], rightToLeft)) > width - 2) { out.push(lineOrder(line, rightToLeft)); line = []; } line.push(w); }
    return [...out, lineOrder(line, rightToLeft)];
  }).join("\n");
}
/** Every text of a document passes here, so no screen or label can forget it. */
function arabicReady(doc: Doc) {
  const text = doc.text.bind(doc) as (...a: unknown[]) => Doc, height = doc.heightOfString.bind(doc);
  const room = (a: unknown[]) => { const o = a.find((x) => x && typeof x === "object") as PDFKit.Mixins.TextOptions | undefined; return o?.lineBreak === false ? Infinity : (o?.width ?? doc.page.width - 40 - (typeof a[0] === "number" ? a[0] : doc.x)); };
  doc.text = ((v: string, ...a: unknown[]) => text(ordered(doc, String(v), room(a)), ...a)) as Doc["text"];
  doc.heightOfString = (v, o) => height(ordered(doc, String(v), room([o])), o);
}
async function logo() { const [x] = await db.select().from(s.settings).where(eq(s.settings.key, "logo")); const id = (x?.value as { docId?: string } | null)?.docId; if (id) { const [d] = await db.select().from(s.documents).where(eq(s.documents.id, id)); if (d) return readStored(d).catch(() => null); } const f = path.join(root, "public/brand/gb-logo.png"); return existsSync(f) ? f : null; }
async function page(title: string, opts: { landscape?: boolean } = {}) {
  const doc = new PDFDocument({ size: "A4", margin: 40, layout: opts.landscape ? "landscape" : "portrait", bufferPages: true, info: { Title: title, Author: "Globe Bridge Solutions SHPK" } });
  arabicReady(doc); doc.registerFont("r", path.join(root, "assets/fonts/DejaVuSans.ttf")); doc.registerFont("b", path.join(root, "assets/fonts/DejaVuSans-Bold.ttf"));
  const parts: Buffer[] = []; doc.on("data", (b: Buffer) => parts.push(b));
  const done = new Promise<Buffer>((ok) => doc.on("end", () => ok(Buffer.concat(parts))));
  const img = await logo(), x = 40;
  if (img) { try { doc.image(img, 40, 28, { fit: [200, 34] }); } catch { /* an unreadable logo never blocks a document */ } }
  return { doc, done, x };
}
function finish(doc: Doc, foot: string) {
  const r = doc.bufferedPageRange();
  for (let i = 0; i < r.count; i++) { doc.switchToPage(i); const y = doc.page.height - 34; doc.page.margins.bottom = 0; doc.font("r").fontSize(7).fillColor(MUTE).text(foot, 40, y, { width: doc.page.width - 140, lineBreak: false }).text(`${i + 1} / ${r.count}`, doc.page.width - 90, y, { width: 50, align: "right", lineBreak: false }); }
  doc.end();
}
const label = (doc: Doc, k: string, v: string, x: number, y: number, w: number) => { doc.font("r").fontSize(7.5).fillColor(MUTE).text(k, x, y, { width: w }); doc.font("b").fontSize(9.5).fillColor(NAVY).text(v || "—", x, doc.y + 1, { width: w }); return doc.y; };
function grid(doc: Doc, cols: { h: string; w: number; num?: boolean }[], rows: (string | null)[][], y0: number, size = 8.5) {
  const x0 = 40; let y = y0;
  const head = () => { doc.rect(x0, y, cols.reduce((t, c) => t + c.w, 0), 20).fill(NAVY); let x = x0; for (const c of cols) { doc.font("b").fontSize(size - 0.5).fillColor("white").text(c.h, x + 5, y + 6, { width: c.w - 10, align: c.num ? "right" : "left", height: 11, ellipsis: true, lineBreak: false }); x += c.w; } y += 20; };
  head();
  for (const r of rows) {
    doc.font("r").fontSize(size);
    const h = Math.max(...r.map((v, i) => doc.heightOfString(String(v ?? ""), { width: cols[i].w - 10 }))) + 10;
    if (y + h > doc.page.height - 60) { doc.addPage(); y = 40; head(); }
    let x = x0;
    r.forEach((v, i) => { doc.font("r").fontSize(size).fillColor("#14253A").text(String(v ?? ""), x + 5, y + 5, { width: cols[i].w - 10, align: cols[i].num ? "right" : "left" }); x += cols[i].w; });
    y += h; doc.moveTo(x0, y).lineTo(x0 + cols.reduce((t, c) => t + c.w, 0), y).lineWidth(0.5).strokeColor(LINE).stroke();
  }
  return y;
}
export async function invoicePdf(c: Ctx, id: string, t: T) {
  const d = await invoiceDetail(c, id), i = d.invoice, sn = d.snapshot, cn = i.type === "CREDIT_NOTE", title = t(cn ? "Credit note" : i.type === "ADVANCE" ? "Advance invoice" : "Invoice");
  const { doc, done, x } = await page(`${title} ${i.number ?? ""}`), W = doc.page.width - 80;
  doc.font("b").fontSize(10).fillColor(NAVY).text(sn.company.name, x, 68, { width: 290 });
  doc.font("r").fontSize(8).fillColor(MUTE).text([sn.company.address, [sn.company.phone, sn.company.email].filter(Boolean).join(" · "), sn.company.website, sn.company.taxId && `${t("Tax number")}: ${sn.company.taxId}`].filter(Boolean).join(" · "), x, doc.y + 2, { width: 300 });
  doc.font("b").fontSize(20).fillColor(GOLD).text(title, 350, 36, { width: W - 310, align: "right" });
  doc.font("b").fontSize(11).fillColor(NAVY).text(i.number ?? t("Draft"), 350, doc.y + 2, { width: W - 310, align: "right" });
  doc.moveTo(40, 112).lineTo(40 + W, 112).lineWidth(1.5).strokeColor(GOLD).stroke();
  const y1 = label(doc, t("Customer"), [sn.party.name, sn.party.ref, sn.party.address, sn.party.phone, sn.party.email].filter(Boolean).join("\n"), 40, 124, 270);
  label(doc, t("Date"), i.issueDate ?? "—", 350, 124, 90); label(doc, t("Due date"), i.dueDate ?? "—", 455, 124, 100); const y2 = label(doc, t("Currency"), i.currency, 350, 156, 90);
  let y = grid(doc, [{ h: t("Description"), w: W - 250 }, { h: t("Candidate"), w: 140 }, { h: t("Amount"), w: 110, num: true }], d.lines.map((l) => [l.description, [l.candidate, l.candidateRef].filter(Boolean).join("\n"), fmt(l.amount, i.currency)]), Math.max(y1, y2) + 18) + 12;
  const row = (k: string, v: string, strong = false) => { doc.font(strong ? "b" : "r").fontSize(strong ? 11 : 9).fillColor(NAVY).text(k, 300, y, { width: 130 }).text(v, 430, y, { width: W - 390, align: "right" }); y += strong ? 20 : 15; };
  row(t("Total"), fmt(d.total, i.currency), true);
  if (!cn) { if (Number(d.credited)) row(t("Credit notes"), `- ${fmt(d.credited, i.currency)}`); row(t("Received"), fmt(d.received, i.currency)); row(t("Balance"), fmt(d.balance, i.currency), true); }
  if (i.type === "ADVANCE") { y += 4; row(t("Agreed price"), fmt(d.agreed.total, i.currency)); row(t("Paid so far"), fmt(d.agreed.settled, i.currency)); row(t("Still to pay"), fmt(d.agreed.balance, i.currency)); }
  if (!cn) {
    // The whole account of these amounts, so the customer sees the original price, every addition and every payment.
    const st = d.statement; y += 8;
    doc.font("b").fontSize(10).fillColor(NAVY).text(t("Account statement"), 40, y); y = doc.y + 4;
    row(t("Original agreed amount"), fmt(st.original, i.currency)); row(t("Additional charges"), fmt(st.additional, i.currency));
    if (Number(st.corrections)) row(t("Corrections"), fmt(st.corrections, i.currency));
    row(t("Updated total amount"), fmt(st.total, i.currency), true); row(t("Payments received"), fmt(st.paid, i.currency)); row(t("Remaining balance"), fmt(st.balance, i.currency), true);
    for (const a of st.additions) { doc.font("r").fontSize(8).fillColor(MUTE).text(`${a.effective_on} · ${t(a.reverses ? "Additional amount taken back" : "Additional amount")}: ${fmt(a.delta, i.currency)} · ${a.reason}`, 40, y, { width: W }); y = doc.y + 2; }
    if (st.payments.length) y = grid(doc, [{ h: t("Date"), w: 90 }, { h: t("Receipt"), w: 120 }, { h: t("Type"), w: 110 }, { h: t("Method"), w: W - 430 }, { h: t("Amount"), w: 110, num: true }],
      st.payments.map((p) => [p.paid_on, p.receipt_no ?? p.number, t(p.pay_type === "INSTALLMENT" ? "Installment" : p.pay_type === "ADDITIONAL" ? "Additional payment" : p.is_advance || p.pay_type === "ADVANCE" ? "Advance" : "Payment"), t(L.METHOD[p.method as keyof typeof L.METHOD]), fmt(p.amount, i.currency)]), y + 4) + 8;
  }
  if (sn.tax) { doc.font("r").fontSize(8).fillColor(MUTE).text(t("{tax} {rate}% is included in the total", { tax: sn.tax.label, rate: sn.tax.rate }), 40, y, { width: 260 }); }
  if (i.notes) { doc.font("r").fontSize(9).fillColor("#14253A").text(i.notes, 40, y + 16, { width: W }); }
  if (i.status === "CANCELLED" || i.status === "DRAFT") { doc.save().rotate(-30, { origin: [300, 420] }).font("b").fontSize(60).fillColor(i.status === "DRAFT" ? MUTE : "#B42318").opacity(0.18).text(t(L.INV_STATUS[i.status]).toUpperCase(), 90, 390, { width: 430, align: "center" }).restore(); doc.opacity(1); }
  finish(doc, `${sn.company.name} · ${i.number ?? t("Draft")}`);
  return { data: await done, name: `${i.number ?? "draft"}.pdf` };
}
export async function receiptPdf(c: Ctx, id: string, t: T) {
  const d = await paymentDetail(c, id), p = d.payment, co = await company(), refund = p.kind === "REFUND";
  // Each party has its own receipt: a candidate, an agency, an employer or a recruitment company never gets another party's template.
  const kind = ({ CANDIDATE: "Candidate", AGENCY: "Agency", EMPLOYER: "Employer", SUPPLIER: "Recruitment company" } as Record<string, string>)[p.partyType];
  const title = t(refund ? "Refund voucher" : p.direction === "IN" ? (kind ? `${kind} receipt` : "Receipt") : "Payment voucher");
  const { doc, done, x } = await page(`${title} ${p.receiptNo ?? p.number}`), W = doc.page.width - 80;
  doc.font("b").fontSize(10).fillColor(NAVY).text(co.name, x, 68, { width: 290 }); doc.font("r").fontSize(8).fillColor(MUTE).text([co.address, [co.phone, co.email].filter(Boolean).join(" · ")].filter(Boolean).join(" · "), x, doc.y + 2, { width: 300 });
  doc.font("b").fontSize(18).fillColor(GOLD).text(title, 350, 36, { width: W - 310, align: "right" }); doc.font("b").fontSize(11).fillColor(NAVY).text(p.receiptNo ?? p.number, 350, doc.y + 2, { width: W - 310, align: "right" });
  doc.moveTo(40, 112).lineTo(40 + W, 112).lineWidth(1.5).strokeColor(GOLD).stroke();
  label(doc, t(p.direction === "IN" ? "Received from" : "Paid to"), d.party, 40, 126, 250); label(doc, t("Amount"), fmt(p.amount, p.currency), 320, 126, 220);
  label(doc, t("Date"), p.paidOn, 40, 166, 120); label(doc, t("Method"), t(L.METHOD[p.method]), 170, 166, 130); label(doc, t("Bank reference"), p.bankRef ?? "—", 320, 166, 110);
  if (p.direction === "IN" && p.kind === "PAYMENT") label(doc, t("Payment type"), t(p.payType === "INSTALLMENT" ? "Installment" : p.payType === "ADDITIONAL" ? "Additional payment" : p.isAdvance || p.payType === "ADVANCE" ? "Advance" : "Payment"), 440, 166, 110);
  let y = 214;
  // A cost document never shows other people's balances, and an unconfirmed payment is never called a receipt.
  if (d.parts.length) y = grid(doc, [{ h: t("For"), w: W - 250 }, { h: t("Candidate"), w: 140 }, { h: t("Amount"), w: 110, num: true }], d.parts.map((l) => [l.description, [l.candidate, l.candidateRef].filter(Boolean).join("\n"), fmt(l.amount, p.currency)]), y) + 10;
  if (Number(d.unallocated)) { doc.font("r").fontSize(9).fillColor(NAVY).text(`${t("Advance, not used yet")}: ${fmt(d.unallocated, p.currency)}${d.forCandidate ? ` · ${t("For candidate")}: ${d.forCandidate}` : ""}`, 40, y); y = doc.y + 6; }
  const own = d.parts.filter((l) => l.own); // a company that pays for a candidate does not see what that person still owes
  if (d.sofar) {
    // The account of this payer only, as it stood when this money arrived: earlier payments apart from this one.
    const s = d.sofar, cur = p.currency, rows: [string, string, boolean?][] = [
      [t("Original agreed amount"), fmt(s.original, cur)],
      ...(Number(s.additional) ? [[t("Additional charges"), fmt(s.additional, cur)] as [string, string]] : []),
      [t("Updated full amount"), fmt(s.total, cur), true],
      [t("Advance previously received"), fmt(s.adv, cur)],
      [t("Installments previously received"), fmt(s.inst, cur)],
      ...(Number(s.other) ? [[t("Other payments previously received"), fmt(s.other, cur)] as [string, string]] : []),
      [t("Previous total paid"), fmt(s.before, cur), true],
      [t("Current payment received"), fmt(s.now, cur), true],
      [t("Total paid after this payment"), fmt(s.after, cur), true],
      [t("Remaining balance"), fmt(s.remaining, cur), true],
    ];
    doc.font("b").fontSize(10).fillColor(NAVY).text(t("Account statement"), 40, y + 2); y = doc.y + 4;
    rows.forEach(([k, v, strong], n) => {
      if (n % 2 === 0) doc.rect(40, y - 2, 300, 15).fill("#EAF3FC");
      doc.font(strong ? "b" : "r").fontSize(9).fillColor(NAVY).text(k, 46, y + 1, { width: 180 }); doc.text(v, 220, y + 1, { width: 114, align: "right" }); y += 15;
    });
    y += 6;
  } else if (p.direction === "IN" && own.length) { doc.font("b").fontSize(10).fillColor(NAVY).text(`${t("Remaining balance")}: ${fmt(add(...own.map((l) => l.balance)), p.currency)}`, 40, y); y = doc.y + 6; }
  if (p.status !== "CONFIRMED") { doc.font("b").fontSize(11).fillColor("#B42318").text(t(L.MONEY_STATUS[p.status]), 40, y + 4); y = doc.y; }
  doc.font("r").fontSize(8).fillColor(MUTE).text(`${t("Received by")}: ${d.collectedBy}     ${t("Confirmed by")}: ${d.confirmedBy}${p.replaces ? `     ${t("This corrects an earlier payment")}` : ""}`, 40, y + 14);
  doc.moveTo(40, y + 78).lineTo(200, y + 78).moveTo(350, y + 78).lineTo(510, y + 78).lineWidth(0.7).strokeColor(MUTE).stroke(); doc.text(t("Company signature"), 40, y + 82, { width: 160 }); doc.text(t("Customer signature"), 350, y + 82, { width: 160 });
  finish(doc, `${co.name} · ${p.number}`);
  return { data: await done, name: `${p.receiptNo ?? p.number}.pdf` };
}
/** The Albanian I-Form, filled from the candidate file, with the passport photo in its 47 × 36 mm box. English like the original. */
export async function iformPdf(c: Ctx, id: string) {
  if (!c.staff || !can(c, "documents.private")) throw forbidden();
  const sh = await iformSheet(c, id), k = sh.k, items = iformItems(sh), missing = iformMissing(items);
  const { doc, done, x } = await page(`I-Form ${k.ref} ${sh.name}`), W = doc.page.width - 80, PW = 102, PH = 133, px = doc.page.width - 40 - PW, py = 30;
  const img = sh.photo ? await readStored(sh.photo).catch(() => null) : null;
  doc.rect(px, py, PW, PH).lineWidth(0.8).strokeColor(LINE).stroke();
  if (img) { try { doc.save(); doc.rect(px, py, PW, PH).clip(); doc.image(img, px, py, { cover: [PW, PH], align: "center", valign: "center" }); doc.restore(); } catch { doc.restore(); } }
  else doc.font("r").fontSize(7.5).fillColor(MUTE).text("Photo\n47 mm × 36 mm\n(not uploaded)", px + 6, py + PH / 2 - 14, { width: PW - 12, align: "center" });
  doc.font("r").fontSize(6.5).fillColor(MUTE).text("47 mm × 36 mm", px, py + PH + 3, { width: PW, align: "center" });
  const aw = px - x - 16, born = [k.dateOfBirth && `Born ${k.dateOfBirth.split("-").reverse().join(".")}`, k.placeOfBirth && `in ${k.placeOfBirth}`].filter(Boolean).join(" ");
  const land = (v: string | null) => { try { return v ? new Intl.DisplayNames(["en"], { type: "region" }).of(v) ?? v : null; } catch { return v; } };
  doc.font("b").fontSize(26).fillColor(GOLD).text("I-FORM", x, 78, { width: aw });
  doc.font("b").fontSize(14).fillColor(NAVY).text(sh.name, x, doc.y + 2, { width: aw });
  doc.font("r").fontSize(8.5).fillColor(MUTE).text([`Ref. ${k.ref}`, born || null, k.nationality && `Nationality: ${land(k.nationality)}`, k.passportNo && `Passport: ${k.passportNo}`].filter(Boolean).join("  ·  "), x, doc.y + 3, { width: aw });
  let y = Math.max(doc.y, py + PH + 12) + 12;
  const room = (h: number) => { if (y + h > doc.page.height - 60) { doc.addPage(); y = 40; } };
  for (const it of items) {
    if (!it.no) { room(40); doc.moveTo(x, y).lineTo(x + W, y).lineWidth(0.6).strokeColor(GOLD).stroke(); y += 8; }
    let first = true;
    for (const r of it.rows) {
      doc.font("b").fontSize(10.5);
      const ans = r.a ?? "", ah = ans ? doc.heightOfString(ans, { width: W - 30 }) : 14;
      room(ah + 28);
      if (first && it.no) doc.font("b").fontSize(11).fillColor(GOLD).text(`${it.no}.`, x, y, { width: 24 });
      first = false;
      doc.font("r").fontSize(8).fillColor(MUTE).text(r.q, x + 28, y, { width: W - 30 });
      const ay = doc.y + 2;
      if (!r.a) { doc.moveTo(x + 28, ay + 12).lineTo(x + W, ay + 12).dash(2, { space: 2 }).lineWidth(0.6).strokeColor("#9AA8B8").stroke().undash(); y = ay + 20; }
      else {
        const done = r.file && r.a.startsWith("Attached");
        doc.font("b").fontSize(10.5).fillColor(done ? "#1E7B34" : NAVY).text(`${done ? "✓ " : ""}${r.a}`, x + 28, ay, { width: W - 30 });
        y = doc.y + 8;
      }
      if (r.table?.length) { y = grid(doc, [{ h: "Surname", w: 150 }, { h: "Name", w: 150 }, { h: "Birthdate", w: 110 }, { h: "Gender", w: 105 }], r.table, y) + 10; }
    }
    y += 4;
  }
  room(60);
  doc.moveTo(x, y).lineTo(x + W, y).lineWidth(0.5).strokeColor(LINE).stroke(); y += 8;
  doc.font("r").fontSize(8).fillColor(MUTE).text(missing.length ? `Still to complete: ${missing.length} item(s). Empty lines can be filled in by hand.` : "All items of this form are complete.", x, y, { width: W });
  doc.text(`Prepared by Globe Bridge Solutions SHPK on ${new Date().toISOString().slice(0, 10).split("-").reverse().join(".")}. Signature of the applicant: ______________________`, x, doc.y + 10, { width: W });
  finish(doc, `I-Form · ${k.ref} · ${sh.name}`);
  await iformOpened(c, sh);
  return { data: await done, name: `I-Form ${k.ref}.pdf` };
}

export async function tablePdf(tb: Table, t: T) {
  const { doc, done, x } = await page(tb.title, { landscape: true }), co = await company(), W = doc.page.width - 80;
  doc.font("b").fontSize(15).fillColor(NAVY).text(tb.title, x, 68, { width: W }); doc.font("r").fontSize(9).fillColor(MUTE).text(`${co.name}${tb.sub ? ` · ${tb.sub}` : ""}`, x, doc.y + 2);
  const size = tb.cols.length > 11 ? 6 : tb.cols.length > 8 ? 7 : 8, weight = tb.cols.map((c, i) => Math.min(Math.max(c.h.length, ...tb.rows.slice(0, 200).map((r) => String(r[i] ?? "").length), 5), 32)), sum = weight.reduce((a, b) => a + b, 0);
  if (tb.rows.length) grid(doc, tb.cols.map((c, i) => ({ h: c.h, w: (W * weight[i]) / sum, num: c.num })), tb.rows.map((r) => r.map((v) => (v === null ? "" : String(v)))), 112, size); else doc.fontSize(10).text(t("There is nothing to show for this choice"), 40, 116);
  finish(doc, `${co.name} · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
  return done;
}

/** A report from the report engine: company header, title, period, filters, who made it, totals and the table.
 * The heading row repeats on every page, a group never starts at the bottom of a page, and Arabic reads right to left. */
export async function reportPdf(r: ReportOut, t: T, rtl = false) {
  const { doc, done } = await page(r.title, { landscape: r.landscape }), co = await company(), W = doc.page.width - 80, right = rtl ? "right" : "left";
  doc.font("b").fontSize(9).fillColor(NAVY).text(co.name, 260, 30, { width: W - 220, align: "right" });
  doc.font("r").fontSize(7.5).fillColor(MUTE).text([co.address, [co.phone, co.email].filter(Boolean).join(" · ")].filter(Boolean).join(" · "), 260, doc.y + 1, { width: W - 220, align: "right" });
  doc.moveTo(40, 72).lineTo(40 + W, 72).lineWidth(1.5).strokeColor(GOLD).stroke();
  doc.font("b").fontSize(16).fillColor(NAVY).text(r.title, 40, 82, { width: W, align: right });
  const meta = [`${t("Period")}: ${r.sub ?? ""}`, `${t("Generated on")}: ${r.at} UTC`, `${t("Generated by")}: ${r.by}`, `${t("Lines")}: ${r.rows.length}`].join("     ");
  doc.font("r").fontSize(8).fillColor(MUTE).text(meta, 40, doc.y + 3, { width: W, align: right });
  if (r.filters.length) doc.font("r").fontSize(8).fillColor("#14253A").text(`${t("Filters")}: ${r.filters.join(" · ")}`, 40, doc.y + 2, { width: W, align: right });
  let y = doc.y + 8;
  // totals as small boxes
  if (r.summary.length) {
    const per = Math.min(6, r.summary.length), bw = (W - (per - 1) * 6) / per;
    r.summary.forEach(([k, v], i) => {
      const col = i % per, x = 40 + col * (bw + 6); if (i && col === 0) y += 40;
      doc.roundedRect(x, y, bw, 34, 3).fill("#EAF3FC");
      doc.font("r").fontSize(7).fillColor(MUTE).text(k, x + 6, y + 5, { width: bw - 12, height: 10, ellipsis: true, lineBreak: false, align: right });
      doc.font("b").fontSize(11).fillColor(NAVY).text(v, x + 6, y + 17, { width: bw - 12, lineBreak: false, align: right });
    });
    y += 44;
  }
  if (!r.rows.length) { doc.font("r").fontSize(10).fillColor(NAVY).text(t("There is nothing to show for this choice"), 40, y + 4); finish(doc, `${co.name} · ${r.title}`); return done; }
  // column widths from the content, then the table
  const order = r.cols.map((_, i) => i); if (rtl) order.reverse();
  const size = r.cols.length > 11 ? 6.5 : r.cols.length > 8 ? 7.5 : 8.5;
  const weight = order.map((i) => Math.min(Math.max(r.cols[i].h.length * 0.8, ...r.rows.slice(0, 300).map((x) => String(x[i] ?? "").length), 4), 34)), sum = weight.reduce((a, b) => a + b, 0);
  const cols = order.map((i, k) => ({ h: r.cols[i].h, w: (W * weight[k]) / sum, num: r.cols[i].num, i }));
  const head = () => { doc.rect(40, y, W, 20).fill(NAVY); let x = 40; for (const c of cols) { doc.font("b").fontSize(size - 0.5).fillColor("white").text(c.h, x + 4, y + 6, { width: c.w - 8, align: c.num ? "right" : right, height: 11, ellipsis: true, lineBreak: false }); x += c.w; } y += 20; };
  const room = (h: number) => { if (y + h > doc.page.height - 56) { doc.addPage(); y = 40; head(); } };
  head();
  let last: string | null | undefined;
  r.rows.forEach((row, n) => {
    const g = r.groups?.[n];
    if (r.groups && g !== last) {
      const count = r.groups.filter((x) => x === g).length;
      room(40); // a group heading is never the last line of a page
      doc.rect(40, y, W, 17).fill("#EAF3FC"); doc.font("b").fontSize(size + 0.5).fillColor(NAVY).text(`${g}  (${count})`, 46, y + 4, { width: W - 12, align: right, lineBreak: false }); y += 17; last = g;
    }
    doc.font("r").fontSize(size);
    const h = Math.max(...cols.map((c) => doc.heightOfString(String(row[c.i] ?? ""), { width: c.w - 8 }))) + 8;
    room(h);
    if (n % 2 === 1) doc.rect(40, y, W, h).fill("#F7FAFD");
    let x = 40;
    for (const c of cols) { doc.font("r").fontSize(size).fillColor("#14253A").text(String(row[c.i] ?? ""), x + 4, y + 4, { width: c.w - 8, align: c.num ? "right" : right }); x += c.w; }
    y += h; doc.moveTo(40, y).lineTo(40 + W, y).lineWidth(0.4).strokeColor(LINE).stroke();
  });
  finish(doc, `${co.name} · ${r.title} · ${t("Generated by")}: ${r.by}`);
  return done;
}
