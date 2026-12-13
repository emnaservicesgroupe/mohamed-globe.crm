"use client";
import { useState } from "react";
import { adjustAction, agreementAction, creditNoteAction, expenseAction, incomeAction, payObligationAction, paymentAction, priceAction, refundAction } from "@/app/actions";
import { METHOD, PARTY } from "@/lib/labels";
import { ActionForm, Check, F, Save, Upload, useT, type Opt } from "./client";

export type Acc = Opt & { currency: string };
const useMethods = () => { const t = useT(); return Object.entries(METHOD).map(([v, l]) => ({ v, l: t(l) })); };
/** The fields every movement of money has. The currency is the one of the chosen cash box or bank account. */
function Way({ accounts, currency, amount, day, staff, confirm }: { accounts: Acc[]; currency?: string; amount?: string; day: string; staff?: Opt[]; confirm?: boolean }) {
  const t = useT(), methods = useMethods(), list = currency ? accounts.filter((a) => a.currency === currency) : accounts, [m, setM] = useState("CASH");
  return <>
    <F name="amount" inputMode="decimal" label={currency ? `${t("Amount")} (${currency})` : t("Amount")} value={amount} required /><F name="accountId" label={t("Cash box or bank account")} options={list} required /><F name="paidOn" type="date" label={t("Date")} value={day} max={day} required />
    <F name="method" label={t("Method")} options={methods} value="CASH" required onChange={setM} /><F name="bankRef" label={t("Bank reference")} required={m === "BANK_TRANSFER"} />{staff && <F name="collectedBy" label={t("Collected by")} options={staff} empty={t("Me")} />}
    {confirm && <div className="col-span-full"><Check name="confirmNow" label={t("I checked the money: confirm it now")} /></div>}
  </>;
}
export function PaymentForm({ direction = "IN", party, partyId, parties, accounts, currency, amount, day, staff, confirm, obligationIds = [], open, onlyListed }: { direction?: "IN" | "OUT"; party?: string; partyId?: string; parties?: Record<string, Opt[]>; accounts: Acc[]; currency?: string; amount?: string; day: string; staff?: Opt[]; confirm?: boolean; obligationIds?: string[]; open?: { id: string; label: string }[]; onlyListed?: boolean }) {
  const t = useT(), [type, setType] = useState(party ?? "CANDIDATE"), [dir, setDir] = useState<string>(direction);
  return (
    <ActionForm action={paymentAction} className="grid gap-3 sm:grid-cols-2">
      {party ? <><input type="hidden" name="partyType" value={party} /><input type="hidden" name="partyId" value={partyId} /><input type="hidden" name="direction" value={direction} /></> : <>
        {confirm ? <F name="direction" label={t("Direction")} value={dir} required options={[{ v: "IN", l: t("Received") }, { v: "OUT", l: t("Paid") }]} onChange={(v) => { setDir(v); setType(v === "IN" ? "CANDIDATE" : "SUPPLIER"); }} /> : <input type="hidden" name="direction" value="IN" />}
        <F key={dir} name="partyType" label={t(dir === "IN" ? "Received from" : "Paid to")} value={type} required options={(dir === "IN" ? ["CANDIDATE", "AGENCY", "EMPLOYER"] : ["SUPPLIER", "STAFF"]).filter((x) => parties?.[x]).map((x) => ({ v: x, l: t(x === "STAFF" ? "Employee (advance)" : PARTY[x]) }))} onChange={setType} />
        <F key={type} name="partyId" label={t("Name")} required options={parties?.[type] ?? []} wide />
      </>}
      {obligationIds.map((x) => <input key={x} type="hidden" name="obligationIds" value={x} />)}
      {open && open.length > 1 && <fieldset className="col-span-full"><legend className="label">{t("Pay these first (the rest goes to the oldest amounts)")}</legend><div className="max-h-40 overflow-y-auto rounded-md border border-line p-2">{open.map((o) => <label key={o.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="obligationIds" value={o.id} className="accent-navy" />{o.label}</label>)}</div></fieldset>}
      <Way {...{ accounts, currency, amount, day, staff, confirm }} />
      <F name="note" label={t("Note")} wide />
      {onlyListed !== undefined && <div className="col-span-full"><Check name="onlyListed" label={t("Keep the rest as credit")} /></div>}
      <div className="col-span-full">{!confirm && <p className="hint mb-2">{t("The payment waits until accounting confirms it.")}</p>}<Save>{t("Save the payment")}</Save></div>
    </ActionForm>
  );
}
export function PayOut({ id, accounts, currency, balance, day, confirm }: { id: string; accounts: Acc[]; currency: string; balance: string; day: string; confirm: boolean }) { return <ActionForm action={payObligationAction} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="id" value={id} /><Way {...{ accounts, currency, amount: trim(balance), day, confirm }} /><div className="col-span-full"><Save /></div></ActionForm>; }
export function RefundForm({ obligationId, currency, max, accounts, day }: { obligationId: string; currency: string; max: string; accounts: Acc[]; day: string }) { const t = useT(); return <ActionForm action={refundAction} className="grid gap-3 sm:grid-cols-2" ask={t("This records real money going back. Continue?")}><input type="hidden" name="obligationId" value={obligationId} /><Way {...{ accounts, currency, amount: trim(max), day }} /><F name="reason" label={t("Reason")} required wide /><div className="col-span-full"><Save>{t("Record the refund")}</Save></div></ActionForm>; }
export function AdjustForm({ id, currency, amount }: { id: string; currency: string; amount: string }) { const t = useT(); return <ActionForm action={adjustAction} className="space-y-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="currency" value={currency} /><F name="amount" inputMode="decimal" label={`${t("New total amount")} (${currency})`} value={trim(amount)} required /><F name="reason" label={t("Reason")} required hint={t("The first amount stays in the history")} /><Save /></ActionForm>; }
export const trim = (v: string) => v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
export function PriceForm({ partyType, partyId, services, stages, currencies, day, types, agreement }: { partyType?: string; partyId?: string; services: Opt[]; stages: Opt[]; currencies: Opt[]; day: string; types?: Opt[]; agreement?: boolean }) {
  const t = useT(), [mode, setMode] = useState("PAID");
  return (
    <ActionForm action={agreement ? agreementAction : priceAction} className="grid gap-3 sm:grid-cols-2">
      {partyId && <input type="hidden" name="partyId" value={partyId} />}
      {partyType ? <input type="hidden" name="partyType" value={partyType} /> : <F name="partyType" label={t("Price for")} options={types} required />}
      {agreement && <><F name="title" label={t("Title of the agreement")} required wide /><F name="startsOn" type="date" label={t("Starts on")} value={day} /><F name="endsOn" type="date" label={t("Ends on")} /><F name="expectedCandidates" type="number" min="1" label={t("Expected number of candidates")} /></>}
      <F name="serviceId" label={t("Service")} options={services} required={!partyId} empty={t("All services")} />
      <F name="mode" label={t("Payment")} value="PAID" required options={[{ v: "PAID", l: t("Paid") }, { v: "FREE", l: t("Free (no charge)") }]} onChange={setMode} />
      <F name="amount" inputMode="decimal" label={t(partyType === "SUPPLIER" ? "Purchase price per candidate" : "Price per candidate")} required={mode === "PAID"} disabled={mode === "FREE"} /><F name="currency" label={t("Currency")} options={currencies} value="EUR" required />
      <F name="advance" inputMode="decimal" label={t("Advance")} disabled={mode === "FREE"} /><F name="accrualStage" label={t("Becomes due at")} options={stages} empty={t("When the application is created")} />
      <F name="effectiveFrom" type="date" label={t("Valid from")} value={day} hint={t("Older applications keep the price they had")} /><F name="note" label={t("Note")} />
      {agreement && <F name="notes" label={t("Terms and notes")} rows={3} wide />}
      <div className="col-span-full"><Save /></div>
    </ActionForm>
  );
}
export function CreditNoteForm({ invoiceId, lines, currency }: { invoiceId: string; lines: Opt[]; currency: string }) { const t = useT(); return <ActionForm action={creditNoteAction} className="space-y-3"><input type="hidden" name="invoiceId" value={invoiceId} /><input type="hidden" name="currency" value={currency} /><F name="obligationId" label={t("Line")} options={lines} value={lines[0]?.v} required /><F name="amount" inputMode="decimal" label={`${t("Amount")} (${currency})`} required /><F name="reason" label={t("Reason")} required /><Save>{t("Issue the credit note")}</Save></ActionForm>; }
export function ExpenseForm({ categories, currencies, day, recruiters }: { categories: Opt[]; currencies: Opt[]; day: string; recruiters?: Opt[] }) { const t = useT(); return <ActionForm action={expenseAction} className="grid gap-3 sm:grid-cols-2"><F name="categoryId" label={t("Category")} options={categories} required /><F name="incurredOn" type="date" label={t("Date")} value={day} max={day} required /><F name="description" label={t("Description")} required wide /><F name="amount" inputMode="decimal" label={t("Amount")} required /><F name="currency" label={t("Currency")} options={currencies} value="ALL" required /><F name="vendor" label={t("Vendor")} />{recruiters && <F name="recruiterId" label={t("Recruitment company")} options={recruiters} empty={t("None")} />}<div className="col-span-full"><Save /></div></ActionForm>; }
export function IncomeForm({ accounts, day }: { accounts: Acc[]; day: string }) { const t = useT(); return <ActionForm action={incomeAction} className="grid gap-3 sm:grid-cols-2"><F name="description" label={t("What is it for")} required /><F name="payer" label={t("Received from")} /><Way accounts={accounts} day={day} /><div className="col-span-full"><Save /></div></ActionForm>; }
export { Upload };
