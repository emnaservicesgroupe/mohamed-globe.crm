import ExcelJS from "exceljs";
import { file, route } from "@/app/api";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/db";
import { audit, need, today } from "@/server/core";
import { dataset, type Cell } from "@/server/lists";
import { tablePdf } from "@/server/pdf";

/** A text that starts like a formula must stay text when Excel opens it. */
const safe = (v: Cell) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v);
export const GET = (req: Request, { params }: { params: Promise<{ name: string }> }) => route(async (c) => {
  need(c, "data.export");
  const { name } = await params, p = Object.fromEntries(new URL(req.url).searchParams), t = await getT(), l = await getLocale(), d = await dataset(c, name, p, t, l), as = p.format ?? "xlsx", fn = `${name}-${today()}`;
  await audit(db, c, { action: "EXPORTED", entity: "export", entityId: name, summary: `${d.title}: ${d.rows.length} (${as})` });
  if (as === "pdf") return file(await tablePdf(d, t), "application/pdf", `${fn}.pdf`);
  if (as === "csv") { const q = (v: Cell) => { const x = String(safe(v) ?? ""); return /[",\n;]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }; return file(Buffer.from("﻿" + [d.cols.map((x) => q(x.h)), ...d.rows.map((r) => r.map(q))].map((r) => r.join(",")).join("\r\n")), "text/csv; charset=utf-8", `${fn}.csv`); }
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(d.title.slice(0, 30).replace(/[\\/*?:[\]]/g, " "), { views: [{ state: "frozen", ySplit: 1, rightToLeft: l === "ar" }] });
  ws.columns = d.cols.map((x, i) => ({ header: x.h, width: Math.min(Math.max(x.h.length, ...d.rows.slice(0, 300).map((r) => String(r[i] ?? "").length)) + 3, 45), style: x.cur ? { numFmt: "#,##0.00#" } : {} }));
  ws.getRow(1).eachCell((x) => { x.font = { bold: true, color: { argb: "FFFFFFFF" } }; x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A2342" } }; });
  for (const r of d.rows) ws.addRow(r.map((v, i) => (d.cols[i].num && v !== null && v !== "" ? Number(v) : safe(v))));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: d.cols.length } };
  return file(Buffer.from(await wb.xlsx.writeBuffer()), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${fn}.xlsx`);
});
