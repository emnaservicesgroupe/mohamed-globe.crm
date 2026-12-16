"use client";
import { fmt, fromMilli, milli, parseAmount, trim, type Currency } from "@/lib/money";
import { useState, useEffect } from "react";
import { additionalAmountAction, adjustAction, correctPaymentAction, draftInvoiceAction, agreementAction, creditNoteAction, expenseAction, incomeAction, payObligationAction, advanceInvoiceAction, paymentAction, planAction, priceAction, refundAction, returnAdvanceAction } from "@/app/actions";
import { METHOD, PARTY, PAY_TYPE_OPTS } from "@/lib/labels";
import { ActionForm, Check, F, Save, Upload, useT, type Opt } from "./client";

export type Acc = Opt & { currency: string };
export const useMethods = () => { const t = useT(); return Object.entries(METHOD).map(([v, l]) => ({ v, l: t(l) })); };
/** The fields every movement of money has. The currency is the one of the chosen cash box or bank account. */
function Way({ accounts, currency, amount, day, staff, confirm, max }: { accounts: Acc[]; currency?: string; amount?: string; day: string; staff?: Opt[]; confirm?: boolean; /** Latest allowed date; today when left out. */ max?: string }) {
  const t = useT(), methods = useMethods(), list = currency ? accounts.filter((a) => a.currency === currency) : accounts, [m, setM] = useState("CASH");
  return <>
    <F name="amount" inputMode="decimal" label={currency ? `${t("Amount")} (${currency})` : t("Amount")} value={amount} required /><F name="accountId" label={t("Cash box or bank account")} options={list} required /><F name="paidOn" type="date" label={t("Date")} value={day} max={max ?? day} required />
    <F name="method" label={t("Method")} options={methods} value="CASH" required onChange={setM} /><F name="bankRef" label={t("Bank reference")} required={m === "BANK_TRANSFER"} />{staff && <F name="collectedBy" label={t("Collected by")} options={staff} empty={t("Me")} />}
    {confirm && <div className="col-span-full"><Check name="confirmNow" on label={t("I checked the money: confirm it now")} /></div>}
  </>;
}
export function PaymentForm({ direction = "IN", party, partyId, parties, accounts, currency, amount, day, staff, confirm, obligationIds = [], open, onlyListed, people, forCandidate, advance, advanceBox }: { direction?: "IN" | "OUT"; party?: string; partyId?: string; parties?: Record<string, Opt[]>; accounts: Acc[]; currency?: string; amount?: string; day: string; staff?: Opt[]; confirm?: boolean; obligationIds?: string[]; open?: { id: string; label: string }[]; onlyListed?: boolean; /** Candidates a company may pay for. */ people?: Opt[]; /** Fixed candidate: a company pays for this person. */ forCandidate?: string; /** Nothing is paid off: the money waits as an advance. */ advance?: boolean; /** Offer to mark the payment as the agreed advance. */ advanceBox?: boolean }) {
  const t = useT(), [type, setType] = useState(party ?? (forCandidate ? Object.keys(parties ?? {})[0] : "CANDIDATE")), [dir, setDir] = useState<string>(direction);
  return (
    <ActionForm action={paymentAction} className="grid gap-3 sm:grid-cols-2">
      {party ? <><input type="hidden" name="partyType" value={party} /><input type="hidden" name="partyId" value={partyId} /><input type="hidden" name="direction" value={direction} /></> : <>
        {confirm && !forCandidate ? <F name="direction" label={t("Direction")} value={dir} required options={[{ v: "IN", l: t("Received") }, { v: "OUT", l: t("Paid") }]} onChange={(v) => { setDir(v); setType(v === "IN" ? "CANDIDATE" : "SUPPLIER"); }} /> : <input type="hidden" name="direction" value="IN" />}
        <F key={dir} name="partyType" label={t(dir === "IN" ? "Received from" : "Paid to")} value={type} required options={(dir === "IN" ? ["CANDIDATE", "AGENCY", "EMPLOYER", "SUPPLIER"] : ["SUPPLIER", "STAFF"]).filter((x) => parties?.[x]).map((x) => ({ v: x, l: t(x === "STAFF" ? "Employee (advance)" : PARTY[x]) }))} onChange={setType} />
        <F key={type} name="partyId" label={t("Name")} required options={parties?.[type] ?? []} wide />
      </>}
      {forCandidate && <input type="hidden" name="forCandidateId" value={forCandidate} />}
      {advance && <input type="hidden" name="onlyListed" value="1" />}
      {people && ["AGENCY", "EMPLOYER", "SUPPLIER"].includes(type) && <F name="forCandidateId" label={t("For candidate")} options={people} empty={t("No one: a general advance or payment")} hint={t("The money then pays only this candidate's amounts. The rest waits for this candidate.")} wide />}
      {obligationIds.map((x) => <input key={x} type="hidden" name="obligationIds" value={x} />)}
      {open && open.length > 1 && <fieldset className="col-span-full"><legend className="label">{t("Pay these first (the rest goes to the oldest amounts)")}</legend><div className="max-h-40 overflow-y-auto rounded-md border border-line p-2">{open.map((o) => <label key={o.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="obligationIds" value={o.id} className="accent-navy" />{o.label}</label>)}</div></fieldset>}
      <Way {...{ accounts, currency, amount, day, staff, confirm }} />
      {advanceBox && <F name="payType" label={t("Payment type")} value="INSTALLMENT" required options={PAY_TYPE_OPTS.map((x) => ({ v: x.v, l: t(x.l) }))} hint={t("Only a label for the reports. The money counts once.")} />}
      <F name="note" label={t("Note")} wide />
      {onlyListed !== undefined && !advance && !forCandidate && <div className="col-span-full"><Check name="onlyListed" label={t("Keep the rest as an advance")} /></div>}
      <div className="col-span-full">{!confirm && <p className="hint mb-2">{t("The payment waits until accounting confirms it.")}</p>}<Save>{t("Save the payment")}</Save></div>
    </ActionForm>
  );
}
/** A new amount agreed later. It raises what is owed; it is not money received. */
export function AdditionalAmountForm({ agreements, day }: { agreements: { v: string; l: string; currency: string }[]; day: string }) {
  const t = useT(), [pick, setPick] = useState(agreements[0]?.v ?? ""), cur = agreements.find((x) => x.v === pick)?.currency ?? "";
  return <ActionForm action={additionalAmountAction} className="grid gap-3 sm:grid-cols-2">
    {agreements.length > 1 ? <F name="obligationId" label={t("Add to")} value={pick} required options={agreements} onChange={setPick} wide /> : <input type="hidden" name="obligationId" value={pick} />}
    <F name="amount" inputMode="decimal" label={`${t("Additional amount")} (${cur})`} required /><F name="on" type="date" label={t("Date")} value={day} max={day} required />
    <F name="reason" label={t("Reason")} required wide />
    <p className="hint col-span-full">{t("The original price stays as it was. The additional amount is added to what is owed and the balance is calculated again. It is not a payment.")}</p>
    <div className="col-span-full"><Save>{t("Add the additional amount")}</Save></div>
  </ActionForm>;
}
/** Asks for a part of an agreed amount, such as the advance. */
export function AdvanceInvoiceForm({ id, currency, amount }: { id: string; currency: string; amount: string }) {
  const t = useT();
  return <ActionForm action={advanceInvoiceAction} className="grid gap-3"><input type="hidden" name="obligationId" value={id} /><F name="amount" inputMode="decimal" label={`${t("Amount")} (${currency})`} value={trim(amount)} required /><F name="dueDate" type="date" label={t("Due date")} /><p className="hint">{t("It asks for a part of the agreed amount. The full invoice can still be made later.")}</p><div><Save>{t("Make the advance invoice")}</Save></div></ActionForm>;
}
export function PayOut({ id, accounts, currency, balance, day, confirm }: { id: string; accounts: Acc[]; currency: string; balance: string; day: string; confirm: boolean }) { return <ActionForm action={payObligationAction} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="id" value={id} /><Way {...{ accounts, currency, amount: trim(balance), day, confirm }} /><div className="col-span-full"><Save /></div></ActionForm>; }
export function RefundForm({ obligationId, currency, max, accounts, day, payers = [] }: { obligationId: string; currency: string; max: string; accounts: Acc[]; day: string; payers?: Opt[] }) { const t = useT(); return <ActionForm action={refundAction} className="grid gap-3 sm:grid-cols-2" ask={t("This records real money going back. Continue?")}><input type="hidden" name="obligationId" value={obligationId} />{payers.length > 0 && <F name="payer" label={t("Give the money back to")} options={payers} value={payers[0].v} required wide />}<Way {...{ accounts, currency, amount: trim(max), day }} /><F name="reason" label={t("Reason")} required wide /><div className="col-span-full"><Save>{t("Record the refund")}</Save></div></ActionForm>; }
/** Correct a payment: the wrong one is reversed and the right one is entered against the same amounts owed, in one step. */
export function CorrectPaymentForm({ id, currency, amount, day, today, method, bankRef, payType, accounts, stay }: { id: string; currency: string; amount: string; day: string; today: string; method?: string; bankRef?: string | null; payType?: string | null; accounts: Acc[]; stay?: boolean }) {
  const t = useT();
  return <ActionForm action={correctPaymentAction} className="grid gap-3 sm:grid-cols-2" ask={t("The old payment is reversed and the corrected one is entered. Both stay in the history. Continue?")}>
    <input type="hidden" name="id" value={id} />{stay && <input type="hidden" name="stay" value="1" />}
    <Way {...{ accounts, currency, amount: trim(amount), day, max: today }} />
    <F name="payType" label={t("Payment type")} value={payType ?? "INSTALLMENT"} options={PAY_TYPE_OPTS.map((o) => ({ v: o.v, l: t(o.l) }))} />
    <F name="reason" label={t("What was wrong")} required wide />
    <p className="hint sm:col-span-2">{t("Only the currency stays the same. To change the currency, reverse the payment and record a new one.")}{method ? ` ${t("Before")}: ${t(METHOD[method] ?? method)}${bankRef ? ` · ${bankRef}` : ""}` : ""}</p>
    <div className="sm:col-span-2"><Save>{t("Save the correction")}</Save></div>
  </ActionForm>;
}
/** Make an invoice draft: for whole payment steps, or a custom amount of one step. Nothing is marked paid by an invoice. */
export function InvoiceMaker({ steps }: { steps: { v: string; l: string; currency: string; open: string }[] }) {
  const t = useT(), [mode, setMode] = useState<"steps" | "custom">("steps"), [chosen, setChosen] = useState<string[]>([]);
  if (!steps.length) return <p className="text-mute">{t("Everything agreed is already invoiced.")}</p>;
  const cur = new Set(steps.filter((s) => chosen.includes(s.v)).map((s) => s.currency));
  return <div className="rounded-lg border border-line bg-sky/40 p-4">
    <div className="mb-3 flex gap-4" role="radiogroup"><label className="flex items-center gap-2"><input type="radio" name="invoiceMode" checked={mode === "steps"} onChange={() => setMode("steps")} />{t("Payment steps")}</label><label className="flex items-center gap-2"><input type="radio" name="invoiceMode" checked={mode === "custom"} onChange={() => setMode("custom")} />{t("Custom amount")}</label></div>
    {mode === "steps" ? <ActionForm action={draftInvoiceAction} className="space-y-3" label={t("Invoice payment steps")}>
      <div className="space-y-1">{steps.map((s) => <label key={s.v} className="flex flex-wrap items-center gap-2"><input type="checkbox" name="obligationIds" value={s.v} checked={chosen.includes(s.v)} onChange={(e) => setChosen(e.target.checked ? [...chosen, s.v] : chosen.filter((x) => x !== s.v))} /><span>{s.l}</span><span className="num">{fmt(s.open, s.currency as Currency)}</span></label>)}</div>
      {cur.size > 1 && <p role="alert" className="text-red-800">{t("One invoice has one currency. Choose steps in the same currency.")}</p>}
      <div className="max-w-xs"><F name="dueDate" type="date" label={t("Due date (optional)")} /></div>
      {chosen.length > 0 && cur.size < 2 ? <Save>{t("Generate invoice")}</Save> : <button type="button" className="btn btn-gold opacity-50" disabled>{t("Generate invoice")}</button>}
    </ActionForm> : <ActionForm action={advanceInvoiceAction} className="grid gap-3 sm:grid-cols-3" label={t("Invoice a custom amount")}>
      <F name="obligationId" label={t("For")} options={steps.map((s) => ({ v: s.v, l: `${s.l} (${fmt(s.open, s.currency as Currency)})` }))} required />
      <F name="amount" inputMode="decimal" label={t("Amount")} required /><F name="dueDate" type="date" label={t("Due date (optional)")} />
      <div className="sm:col-span-3"><Save>{t("Generate invoice")}</Save></div>
    </ActionForm>}
  </div>;
}
export function ReturnAdvanceForm({ paymentId, currency, max, accounts, day }: { paymentId: string; currency: string; max: string; accounts: Acc[]; day: string }) { const t = useT(); return <ActionForm action={returnAdvanceAction} className="grid gap-3 sm:grid-cols-2" ask={t("This records real money going back. Continue?")}><input type="hidden" name="paymentId" value={paymentId} /><Way {...{ accounts, currency, amount: trim(max), day }} /><F name="reason" label={t("Reason")} required wide /><div className="col-span-full"><Save /></div></ActionForm>; }
type Row = { dueOn: string; amount: string };
const inMonths = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10); };
const inDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Divides one amount into dated parts: an advance first, then equal parts. Every row can be changed before saving. */
export function PlanForm({ id, currency, total, advance, plan, day }: { id: string; currency: string; total: string; advance?: string; plan: Row[]; day: string }) {
  const t = useT(), cur = currency as Currency, [first, setFirst] = useState(advance && milli(advance) > 0n ? trim(advance) : ""), [n, setN] = useState("3"), [from, setFrom] = useState(inMonths(day, 1)), [step, setStep] = useState("month"), [err, setErr] = useState(""), [list, setList] = useState<Row[]>(plan.map((x) => ({ ...x, amount: trim(x.amount) }))), [auto, setAuto] = useState(plan.length === 0);
  const divide = () => {
    const a = first.trim() ? parseAmount(first, cur) : "0", parts = Number(n);
    if (a === null || milli(a) >= milli(total)) { setErr(t("The advance must be smaller than the amount")); return; }
    if (!Number.isInteger(parts) || parts < 1 || parts > 59 || !from) { setErr(t("Choose how many installments and the first date")); return; }
    const unit = cur === "TND" ? 1n : 10n, rest = milli(total) - milli(a), each = (rest / BigInt(parts) / unit) * unit, when = (i: number) => (step === "month" ? inMonths(from, i) : inDays(from, i * (step === "week" ? 7 : 14)));
    if (each <= 0n) { setErr(t("Choose fewer installments")); return; }
    setErr(""); setList([...(milli(a) > 0n ? [{ dueOn: day, amount: trim(a) }] : []), ...Array.from({ length: parts }, (_, i) => ({ dueOn: when(i), amount: trim(fromMilli(i === parts - 1 ? rest - each * BigInt(parts - 1) : each)) }))]);
  };
  // A new plan shows its rows at once and follows the settings; a hand-changed row stops that until a setting changes again.
  useEffect(() => { if (auto) divide(); }, [first, n, from, step, auto]); // eslint-disable-line react-hooks/exhaustive-deps
  const sum = list.reduce((s, x) => s + milli(parseAmount(x.amount, cur)), 0n), diff = milli(total) - sum, set = (i: number, v: Partial<Row>) => { setAuto(false); setList(list.map((x, k) => (k === i ? { ...x, ...v } : x))); };
  return <div className="space-y-4">
    <div className="grid gap-3 rounded-md bg-sky p-3 sm:grid-cols-4"><div><label className="label" htmlFor="plan-a">{t("Advance now")} ({currency})</label><input id="plan-a" className="input" inputMode="decimal" dir="ltr" value={first} onChange={(e) => { setAuto(true); setFirst(e.target.value); }} /></div><div><label className="label" htmlFor="plan-n">{t("Number of installments")}</label><input id="plan-n" className="input" type="number" min={1} max={59} value={n} onChange={(e) => { setAuto(true); setN(e.target.value); }} /></div><div><label className="label" htmlFor="plan-f">{t("First installment on")}</label><input id="plan-f" className="input" type="date" value={from} onChange={(e) => { setAuto(true); setFrom(e.target.value); }} /></div><div><label className="label" htmlFor="plan-s">{t("Then every")}</label><select id="plan-s" className="input" value={step} onChange={(e) => { setAuto(true); setStep(e.target.value); }}><option value="month">{t("Month")}</option><option value="two">{t("Two weeks")}</option><option value="week">{t("Week")}</option></select></div><div className="sm:col-span-4"><button type="button" className="btn" onClick={divide}>{t("Divide the amount")}</button>{err && <p role="alert" className="mt-2 text-red-700">{err}</p>}</div></div>
    <ActionForm action={planAction} className="grid gap-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="currency" value={currency} />
      {list.length > 0 && <ul className="space-y-2">{list.map((x, i) => <li key={i} className="flex items-center gap-2"><span className="num w-6 text-mute">{i + 1}</span><input aria-label={`${t("Due date")} ${i + 1}`} name="partOn" type="date" required className="input flex-1" value={x.dueOn} onChange={(e) => set(i, { dueOn: e.target.value })} /><input aria-label={`${t("Amount")} ${i + 1}`} name="partAmount" inputMode="decimal" dir="ltr" required className="input flex-1" value={x.amount} onChange={(e) => set(i, { amount: e.target.value })} /><button type="button" className="btn btn-sm" aria-label={`${t("Remove")} ${i + 1}`} onClick={() => { setAuto(false); setList(list.filter((_, k) => k !== i)); }}>✕</button></li>)}</ul>}
      <button type="button" className="btn btn-sm justify-self-start" onClick={() => { setAuto(false); setList([...list, { dueOn: list.length ? inMonths(list[list.length - 1].dueOn || day, 1) : day, amount: diff > 0n ? trim(fromMilli(diff)) : "" }]); }}>{t("Add a row")}</button>
      <p className={diff === 0n ? "text-green-800" : "text-amber-900"}>{t("Total")}: <span className="num" dir="ltr">{fmt(fromMilli(sum), currency)} / {fmt(total, currency)}</span>{diff !== 0n && <> · {t("Difference")}: <span className="num" dir="ltr">{fmt(fromMilli(diff), currency)}</span></>}</p>
      <p className="hint">{t("Money already received counts for the first installments. The agreed price does not change.")}</p><div><Save>{t("Save the installments")}</Save></div></ActionForm>
    {plan.length > 0 && <ActionForm action={planAction} ask={t("Remove the installment plan?")}><input type="hidden" name="id" value={id} /><input type="hidden" name="currency" value={currency} /><input type="hidden" name="remove" value="1" /><Save className="btn btn-sm btn-red">{t("Remove the plan")}</Save></ActionForm>}
  </div>;
}
export function AdjustForm({ id, currency, amount }: { id: string; currency: string; amount: string }) { const t = useT(); return <ActionForm action={adjustAction} className="space-y-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="currency" value={currency} /><F name="amount" inputMode="decimal" label={`${t("New total amount")} (${currency})`} value={trim(amount)} required /><F name="reason" label={t("Reason")} required hint={t("The first amount stays in the history")} /><Save /></ActionForm>; }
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
