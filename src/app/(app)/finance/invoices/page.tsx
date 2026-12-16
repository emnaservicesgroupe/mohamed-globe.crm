import Link from "next/link";
import { staffPage } from "@/app/staff";
import * as L from "@/lib/labels";
import { can } from "@/server/core";
import { listInvoices, mapOptions } from "@/server/lists";
import { Filter } from "@/ui/client";
import { day, Empty, Head, Money, query, Status, str, type SP } from "@/ui/kit";
import { PrintReport } from "@/ui/print-report";
export const metadata = { title: "Invoices" };
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("finance.view", "finance.invoice"), sp = await searchParams, p = { q: str(sp.q), status: str(sp.status) }, list = await listInvoices(c, p);
  return <><Head title={t("Invoices")} sub={t("Create an invoice from the money page of a candidate, agency or employer.")}>{can(c, "finance.view") && <PrintReport m="invoices" params={{ period: "month" }} label={t("Print / Report")} />}{can(c, "data.export") && can(c, "finance.view") && <a className="btn" href={`/api/export/invoices${query(sp, { period: "year" })}`}>Excel</a>}</Head>
    <div className="no-print mb-4 flex flex-wrap items-end gap-2"><form className="min-w-56 flex-[2]"><label className="label" htmlFor="q">{t("Search")}</label><input id="q" name="q" defaultValue={p.q} className="input" /></form><Filter name="status" label={t("Status")} value={p.status} options={mapOptions(t, { DRAFT: "Draft", ISSUED: "Issued", CANCELLED: "Cancelled" })} /></div>
    {list.length ? <div className="scroll-x rounded-lg border border-line bg-white"><table className="tbl"><thead><tr><th>{t("Number")}</th><th>{t("Customer")}</th><th>{t("Date")}</th><th>{t("Due date")}</th><th className="!text-end">{t("Total amount")}</th><th className="!text-end">{t("Balance")}</th><th>{t("Status")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.id}><td><Link className="link num" href={`/finance/invoices/${x.id}`}>{x.number ?? t("Draft")}</Link>{x.type === "ADVANCE" && <div className="text-xs text-mute">{t("Advance invoice")}</div>}{x.type === "CREDIT_NOTE" && <div className="text-xs text-mute">{t("Credit note")}</div>}</td><td>{x.party}<div className="text-xs text-mute">{t(L.PARTY[x.party_type])}</div></td><td>{day(x.issue_date, l)}</td><td>{day(x.due_date, l)}</td><td className="text-end"><Money v={x.total} c={x.currency} /></td><td className="text-end">{x.type !== "CREDIT_NOTE" && x.status === "ISSUED" ? <Money v={x.balance} c={x.currency} strong /> : "—"}</td><td><Status t={t} code={x.status} map={L.INV_STATUS} /></td></tr>)}</tbody></table></div> : <Empty>{t("No invoices yet.")}</Empty>}</>;
}
