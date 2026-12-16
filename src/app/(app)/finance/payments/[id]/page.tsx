import Link from "next/link";
import { closePaymentAction, confirmPaymentAction, creditAction } from "@/app/actions";
import { sql } from "drizzle-orm";
import { load, staffPage } from "@/app/staff";
import { db } from "@/db";
import * as L from "@/lib/labels";
import { can, today } from "@/server/core";
import { options } from "@/server/lists";
import { ReturnAdvanceForm } from "@/ui/money";
import { documentsOf } from "@/server/files";
import { getObligations, paymentDetail } from "@/server/finance";
import { Act, ActionForm, F, Pop, Save, Upload } from "@/ui/client";
import { Card, day, Facts, Head, Money, Note, Status, time } from "@/ui/kit";
import { trim } from "@/lib/money";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { c, t, l } = await staffPage("finance.record", "finance.view"), { id } = await params, d = await load(paymentDetail(c, id)), p = d.payment, confirm = can(c, "finance.confirm"), docs = await documentsOf("PAYMENT", id);
  const open = confirm && Number(d.unallocated) > 0 && p.status === "CONFIRMED" && p.kind === "PAYMENT" && p.partyId ? await getObligations(db, sql`((v.party_type = ${p.partyType} and v.party_id = ${p.partyId}) or (v.party_type = 'CANDIDATE' and v.party_id = ${p.forCandidateId})) and v.currency = ${p.currency} and v.direction = ${p.direction} and v.status = 'ACTIVE' and v.balance > 0`) : [], back = confirm && Number(d.unallocated) > 0 && p.status === "CONFIRMED" && p.kind === "PAYMENT" ? (await options(t, l)).accounts : null;
  return <><Head title={<><span className="num">{p.receiptNo ?? p.number}</span> · <Money v={p.amount} c={p.currency} /></>} sub={<span className="flex items-center gap-2">{t(p.kind === "REFUND" ? "Refund" : p.direction === "IN" ? "Received from" : "Paid to")} {d.party}<Status t={t} code={p.status} map={L.MONEY_STATUS} /></span>}>
      <a className="btn" target="_blank" rel="noreferrer" href={`/api/pdf/receipt/${id}`}>{t("Open the PDF")}</a>
      {p.status === "PENDING" && confirm && <><Act action={confirmPaymentAction} data={{ id }} className="btn btn-main">{t("Confirm")}</Act><Act action={closePaymentAction} data={{ id, to: "REJECTED" }} className="btn btn-red" reason={t("Reject this payment")}>{t("Reject")}</Act></>}
      {p.status === "CONFIRMED" && confirm && <Act action={closePaymentAction} data={{ id, to: "REVERSED" }} className="btn btn-red" reason={t("Reverse this payment (it was entered by mistake)")}>{t("Reverse")}</Act>}</Head>
    {p.closeReason && <div className="mb-4"><Note tone="red">{t(L.MONEY_STATUS[p.status])}: {p.closeReason} · {d.closedBy} · {time(p.closedAt, l)}</Note></div>}
    <div className="grid gap-4 lg:grid-cols-3"><Card title={t("Used for")} className="lg:col-span-2">{d.parts.length ? <div className="scroll-x"><table className="tbl"><thead><tr><th>{t("For")}</th><th>{t("Candidate")}</th><th className="!text-end">{t("Amount")}</th><th className="!text-end">{t("Balance now")}</th></tr></thead><tbody>{d.parts.map((x) => <tr key={x.obligationId}><td>{x.description}<div className="num text-xs text-mute">{x.ref}</div></td><td>{x.candidate || "—"} <span className="num text-xs text-mute">{x.candidateRef}</span></td><td className="text-end"><Money v={x.amount} c={p.currency} /></td><td className="text-end"><Money v={x.balance} c={p.currency} /></td></tr>)}</tbody></table></div> : <p className="text-mute">{t(p.refundOf ? "An unused advance that was given back." : "Nothing yet: the whole amount is an advance.")}</p>}
      {Number(d.unallocated) > 0 && <div className="mt-3"><Note tone="blue">{t("Advance, not used yet")}: <Money v={d.unallocated} c={p.currency} strong />{d.forCandidate && <> · {t("For candidate")}: {d.forCandidate}</>}</Note></div>}
      {Number(d.returned) > 0 && <p className="mt-2 text-mute">{t("Given back")}: <Money v={d.returned} c={p.currency} /></p>}
      {back && <div className="mt-3"><Pop wide className="btn" label={t(p.direction === "IN" ? "Give the advance back" : "We got the advance back")} title={p.receiptNo ?? p.number}><ReturnAdvanceForm paymentId={id} currency={p.currency} max={d.unallocated} accounts={back} day={today()} /></Pop></div>}
      {open.length > 0 && <ActionForm action={creditAction} className="mt-3 flex flex-wrap items-end gap-2"><input type="hidden" name="paymentId" value={id} /><input type="hidden" name="currency" value={p.currency} /><div className="min-w-56 flex-1"><F name="obligationId" label={t("Use the advance for")} required options={open.map((o) => ({ v: o.id, l: `${o.ref} ${o.description} (${Number(o.balance).toFixed(2)})` }))} /></div><F name="amount" inputMode="decimal" label={t("Amount")} value={trim(d.unallocated)} required /><Save>{t("Use")}</Save></ActionForm>}</Card>
      <Card title={t("Details")}><Facts cols={1} rows={[[t("Transaction"), <span key="n" className="num">{p.number}</span>], [t("Date"), day(p.paidOn, l)], [t("Method"), t(L.METHOD[p.method])], [t("Account"), d.account], [t("Bank reference"), p.bankRef], [t("Note"), p.note], ...(d.forCandidate ? [[t("For candidate"), <Link key="k" className="link" href={`/candidates/${p.forCandidateId}?tab=money`}>{d.forCandidate}</Link>] as [string, React.ReactNode]] : []), [t("Collected by"), d.collectedBy], [t("Entered by"), `${d.enteredBy} · ${time(p.createdAt, l)}`], [t("Confirmed by"), p.confirmedAt && `${d.confirmedBy} · ${time(p.confirmedAt, l)}`]]} />{p.partyType === "CANDIDATE" && p.partyId && <Link className="link mt-3 inline-block" href={`/candidates/${p.partyId}?tab=money`}>{t("Open the candidate")}</Link>}</Card>
      <Card title={t("Payment evidence")}>{docs.map((x) => <div key={x.id}><a className="link" href={`/api/files/${x.id}`} target="_blank" rel="noreferrer" dir="auto">{x.fileName}</a></div>)}{can(c, "documents.upload") && <div className="mt-2"><Upload data={{ ownerType: "PAYMENT", ownerId: id, category: "PAYMENT_EVIDENCE" }} label={t("Add a slip or photo")} accept=".pdf,.jpg,.jpeg,.png" /></div>}</Card></div></>;
}
