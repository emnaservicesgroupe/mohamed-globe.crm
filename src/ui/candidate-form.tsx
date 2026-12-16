"use client";
import { useState } from "react";
import { CURRENCIES, fmt, fromMilli, milli, parseAmount, type Currency } from "@/lib/money";
import { candidateAction } from "@/app/actions";
import { AVAIL, GENDER, LANGS, LEVEL, LOCALE_NAME, MARITAL, SOURCE } from "@/lib/labels";
import { ActionForm, Check, F, Save, useLocale, useT, type Opt } from "./client";
import { langName } from "./kit";
import { PAY_TYPE_OPTS } from "@/lib/labels";
import { useMethods } from "./money";

export type FormLists = { countries: Opt[]; destinations: Opt[]; professions: Opt[]; departments: Opt[]; agencies: Opt[]; recruiters: Opt[]; staff: Opt[]; currencies: Opt[]; services?: (Opt & { country: string })[] };
type V = Record<string, unknown>;
export type MoneyLists = { prices: Record<string, { mode: string; amount: string | null; currency: string; advance: string } | null>; accounts: (Opt & { currency: string })[]; apps: boolean; record: boolean; price: boolean; confirm: boolean; day: string };
export function CandidateForm({ v = {}, lists, professions = [], assign, agency, money }: { v?: V; lists: FormLists; professions?: string[]; assign: boolean; agency?: boolean; money?: MoneyLists }) {
  const t = useT(), l = useLocale(), s = (k: string) => (v[k] === null || v[k] === undefined ? "" : String(v[k])), m = (x: Record<string, string>) => Object.entries(x).map(([a, b]) => ({ v: a, l: t(b) }));
  const [source, setSource] = useState(s("sourceType") || "DIRECT"), [langs, setLangs] = useState<{ code: string; level: string }[]>((v.languages as { code: string; level: string }[]) ?? []), [dest, setDest] = useState("");
  const Sec = ({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) => <details open={open} className="card"><summary className="mb-3 text-base font-semibold text-navy">{title}</summary><div className="grid-form">{children}</div></details>;
  const salary = s("expectedSalary").replace(/\.?0+$/, "");
  return (
    <ActionForm action={candidateAction} className="space-y-3">
      <input type="hidden" name="id" value={s("id")} /><input type="hidden" name="version" value={s("version")} />
      {Sec({ title: t("Personal details"), children: <>
        <F name="firstName" label={t("First name")} value={s("firstName")} required /><F name="secondName" label={t("Second name")} value={s("secondName")} /><F name="lastName" label={t("Last name")} value={s("lastName")} />
        <F name="phone" type="tel" label={t("Phone")} value={s("phone")} placeholder="+216 …" /><F name="whatsapp" type="tel" label="WhatsApp" value={s("whatsapp")} /><F name="email" type="email" label={t("E-mail")} value={s("email")} />
        <F name="nationality" label={t("Nationality")} value={s("nationality")} options={lists.countries} hint={t("Where the person is from, not where they will work")} /><F name="dateOfBirth" type="date" label={t("Date of birth")} value={s("dateOfBirth")} /><F name="placeOfBirth" label={t("Place of birth")} value={s("placeOfBirth")} />
        <F name="gender" label={t("Gender")} value={s("gender")} options={m(GENDER)} /><F name="maritalStatus" label={t("Marital status")} value={s("maritalStatus")} options={m(MARITAL)} /><F name="children" type="number" min="0" label={t("Children")} value={s("children")} />
        <F name="residenceCountry" label={t("Country of residence")} value={s("residenceCountry")} options={lists.countries} /><F name="city" label={t("City")} value={s("city")} /><F name="address" label={t("Address")} value={s("address")} />
        <F name="fatherName" label={t("Father's name")} value={s("fatherName")} /><F name="motherName" label={t("Mother's name")} value={s("motherName")} />
      </> })}
      {Sec({ title: t("Work"), children: <>
        <F name="mainProfessionId" label={t("Main profession")} value={s("mainProfessionId")} options={lists.professions} /><F name="yearsExperience" type="number" min="0" label={t("Years of experience")} value={s("yearsExperience")} /><F name="availability" label={t("Availability")} value={s("availability")} options={m(AVAIL)} />
        <fieldset className="col-span-full"><legend className="label">{t("Other professions")}</legend><div className="max-h-36 columns-2 overflow-y-auto rounded-md border border-line p-2 sm:columns-3 lg:columns-4">{lists.professions.map((p) => <label key={p.v} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="professions" value={p.v} defaultChecked={professions.includes(p.v)} className="accent-navy" />{p.l}</label>)}</div></fieldset>
        <F name="skills" label={t("Skills")} value={((v.skills as string[]) ?? []).join(", ")} hint={t("Separate them with commas")} wide />
        <fieldset className="col-span-full"><legend className="label">{t("Languages")}</legend><div className="flex flex-wrap gap-2">{langs.map((x) => <span key={x.code} className="inline-flex items-center gap-1 rounded-md border border-line p-1"><input type="hidden" name="lang" value={x.code} />{langName(x.code, l)}<select name={`level_${x.code}`} defaultValue={x.level} aria-label={`${t("Level")}: ${langName(x.code, l)}`} className="rounded border border-line px-1 py-0.5">{Object.entries(LEVEL).map(([a, b]) => <option key={a} value={a}>{t(b)}</option>)}</select><button type="button" className="px-1" onClick={() => setLangs(langs.filter((y) => y.code !== x.code))} aria-label={`${t("Remove")} ${langName(x.code, l)}`}>✕</button></span>)}
          <select aria-label={t("Add a language")} value="" className="input w-auto" onChange={(e) => e.target.value && setLangs([...langs, { code: e.target.value, level: "GOOD" }])}><option value="">{t("Add a language")}</option>{LANGS.filter((x) => !langs.some((y) => y.code === x)).map((x) => <option key={x} value={x}>{langName(x, l)}</option>)}</select></div></fieldset>
        <F name="preferredDestination" label={t("Preferred country")} value={s("preferredDestination")} options={lists.destinations} /><F name="preferredPosition" label={t("Preferred position")} value={s("preferredPosition")} /><F name="availableFrom" type="date" label={t("Available from")} value={s("availableFrom")} />
        <F name="expectedSalary" inputMode="decimal" label={t("Expected salary per month")} value={salary} /><F name="expectedSalaryCurrency" label={t("Currency")} value={s("expectedSalaryCurrency")} options={lists.currencies} /><span />
        <F name="experience" label={t("Work experience")} value={s("experience")} rows={3} wide /><F name="education" label={t("Education")} value={s("education")} rows={2} /><F name="certificates" label={t("Certificates")} value={s("certificates")} rows={2} />
      </> })}
      {Sec({ title: t("Passport"), children: <>
        <F name="passportNo" label={t("Passport number")} value={s("passportNo")} autoComplete="off" /><F name="passportIssuedOn" type="date" label={t("Issue date")} value={s("passportIssuedOn")} /><F name="passportExpiresOn" type="date" label={t("Expiry date")} value={s("passportExpiresOn")} hint={t("Copy it from the passport. Leave it empty when it is not known.")} />
        <F name="passportNationality" label={t("Nationality in the passport")} value={s("passportNationality")} options={lists.countries} /><F name="passportIssuingCountry" label={t("Issuing country")} value={s("passportIssuingCountry")} options={lists.countries} />
        {!agency && <Check name="passportVerified" label={t("I compared these details with the real passport")} on={v.passportVerified === true} />}
      </> })}
      {agency ? !s("id") && <section className="card"><h2 className="mb-3">{t("Application")}</h2><div className="grid-form"><F name="destination" label={t("Destination")} options={lists.destinations} required onChange={setDest} /><F key={dest} name="serviceId" label={t("Service")} options={(lists.services ?? []).filter((x) => x.country === dest)} /></div></section>
        : Sec({ title: t("Source and responsibility"), children: <>
          <F name="sourceType" label={t("Source")} value={source} options={m(SOURCE)} required onChange={setSource} /><F name="recruiterId" label={t("Recruitment company (supplies the candidate)")} value={s("recruiterId")} options={lists.recruiters} empty={t("None")} /><F name="agencyId" label={t("Agency (our client)")} value={s("agencyId")} options={lists.agencies} empty={t("None")} hint={t("A candidate can have both")} />
          <F name="departmentId" label={t("Department")} value={s("departmentId")} options={lists.departments} /><F name="assignedTo" label={t("Responsible employee")} value={s("assignedTo")} options={lists.staff} disabled={!assign} empty={t("Me")} />{!assign && s("assignedTo") && <input type="hidden" name="assignedTo" value={s("assignedTo")} />}<F name="preferredLocale" label={t("Language for messages")} value={s("preferredLocale") || "en"} required options={Object.entries(LOCALE_NAME).map(([a, b]) => ({ v: a, l: b }))} />
          <F name="notes" label={t("Internal notes")} value={s("notes")} rows={3} wide hint={t("Only employees see this")} />
        </> })}
      {!s("id") && !agency && money && (money.apps || money.record) && <MoneySection lists={lists} money={money} />}
      <section className="card"><h2 className="mb-2">{t("Agreement of the candidate")}</h2>
        <Check name="shareConsent" label={t("Agrees that employers see the photo, videos and work profile")} on={v.shareConsent === true} hint={t("Without this the candidate cannot be put in an employer link")} />
        <Check name="emailConsent" label={t("Agrees to receive news and greetings by e-mail")} on={v.emailConsent === true} />
        <div className="max-w-sm"><F name="displayName" label={t("Name that employers see")} value={s("displayName")} hint={t("Empty: first name and first letter of the last name")} /></div>
      </section>
      {!s("id") && <Check name="allowSimilar" label={t("A similar person exists, but this is somebody else")} hint={t("Use it only after you opened the other file")} />}
      <div className="sticky bottom-0 flex gap-2 border-t border-line bg-[#f5f8fc] py-3"><Save>{t(s("id") ? "Save changes" : agency ? "Send the candidate" : "Save the candidate")}</Save></div>
    </ActionForm>
  );
}
/** The first application with its price, and the money received now. Saved together with the candidate. */
function MoneySection({ lists, money }: { lists: FormLists; money: MoneyLists }) {
  const t = useT(), methods = useMethods(), [dest, setDest] = useState(""), [svc, setSvc] = useState(""), [own, setOwn] = useState(""), [ownAdv, setOwnAdv] = useState(""), [ownCur, setOwnCur] = useState("EUR");
  const [got, setGot] = useState(false), [amt, setAmt] = useState(""), [method, setMethod] = useState("CASH"), [ptype, setPtype] = useState("ADVANCE"), [extra, setExtra] = useState(""), adv = ptype === "ADVANCE";
  const p = svc ? money.prices[svc] : undefined, special = money.price && !!dest && own.trim() !== "", cur = (special ? ownCur : p?.currency ?? ownCur) as Currency;
  const num = (v: string) => { const x = parseAmount(v, cur); return x === null ? null : milli(x); };
  const total = special ? num(own) : p ? (p.mode === "FREE" ? 0n : p.amount ? milli(p.amount) : null) : null, agreedAdv = special ? (ownAdv.trim() ? num(ownAdv) : 0n) : p ? milli(p.advance || "0") : null;
  const plus = money.price && dest && extra.trim() ? num(extra) : 0n, full = total !== null && plus !== null ? total + plus : null;
  const now = got ? (amt.trim() ? num(amt) : 0n) : 0n, left = full !== null && now !== null ? full - now : null, show = (x: bigint | null) => (x === null ? "—" : fmt(fromMilli(x), cur));
  const accounts = money.accounts.filter((a) => a.currency === cur), noPrice = !!svc && !special && (p === null || (p?.mode === "PAID" && !p.amount));
  const row = (k: string, v: string, cls = "") => <div className={`flex justify-between gap-4 ${cls}`}><span>{k}</span><span className="num" dir="ltr">{v}</span></div>;
  return <section className="card"><h2 className="mb-1">{t("Candidate financial information")}</h2><p className="hint mb-3">{t("Optional. It opens the first application and records the money received now. Later payments are added in the candidate's financial history.")}</p>
    <div className="grid-form">
      {money.apps && <><F name="destination" label={t("Destination")} options={lists.destinations} empty={t("No application yet")} onChange={(x) => { setDest(x); setSvc(""); }} /><F key={dest} name="serviceId" label={t("Service")} options={(lists.services ?? []).filter((x) => x.country === dest)} onChange={setSvc} />
        <div><div className="label">{t("Total fee")}</div><div className="py-2 font-semibold">{noPrice ? <span className="text-amber-900">{t("Price not set – needs manager")}</span> : !svc && !special ? "—" : p?.mode === "FREE" && !special ? t("No charge") : show(total)}</div><p className="hint">{t(money.price ? "From the price list, unless you write a different total below." : "From the price list. Only the manager changes prices.")}</p></div>
        {money.price && dest && <><div><label className="label" htmlFor="plan_amount">{t("Different total for this candidate")}</label><input id="plan_amount" name="plan_amount" className="input" inputMode="decimal" dir="ltr" value={own} onChange={(e) => setOwn(e.target.value)} /></div>
          <div><label className="label" htmlFor="plan_advance">{t("Agreed advance")}</label><input id="plan_advance" name="plan_advance" className="input" inputMode="decimal" dir="ltr" value={ownAdv} onChange={(e) => setOwnAdv(e.target.value)} disabled={!special} /></div>
          <div><label className="label" htmlFor="plan_currency">{t("Currency")}</label><select id="plan_currency" name="plan_currency" className="input" value={ownCur} onChange={(e) => setOwnCur(e.target.value)} disabled={!special}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select></div>
          {special && <F name="planReason" label={t("Why is the price different?")} required wide />}
          <input type="hidden" name="add_currency" value={cur} />
          <div><label className="label" htmlFor="add_amount">{t("Additional amount")} ({cur})</label><input id="add_amount" name="add_amount" className="input" inputMode="decimal" dir="ltr" value={extra} onChange={(e) => setExtra(e.target.value)} /><p className="hint">{t("Optional. An extra amount on top of the price. It is not a payment.")}</p></div>
          {extra.trim() !== "" && <F name="add_reason" label={t("Reason for the additional amount")} required wide />}</>}</>}
      <div className="col-span-full"><label className="flex items-center gap-2"><input type="checkbox" name="received" value="1" checked={got} onChange={(e) => setGot(e.target.checked)} className="accent-navy" />{t("Money was received now")}</label></div>
      {got && <>
        <div><label className="label" htmlFor="pay_amount">{t("Amount received")} ({cur})</label><input id="pay_amount" name="amount" className="input" inputMode="decimal" dir="ltr" required value={amt} onChange={(e) => setAmt(e.target.value)} /></div>
        <div><label className="label" htmlFor="pay_account">{t("Cash box or bank account")}</label><select id="pay_account" name="accountId" className="input" required>{accounts.map((a) => <option key={a.v} value={a.v}>{a.l}</option>)}</select>{!accounts.length && <p className="text-xs text-red-700">{t("There is no cash box or bank account in {currency}", { currency: cur })}</p>}</div>
        <div><label className="label" htmlFor="pay_day">{t("Payment date")}</label><input id="pay_day" name="paidOn" type="date" className="input" defaultValue={money.day} max={money.day} required /></div>
        <div><label className="label" htmlFor="pay_method">{t("Payment method")}</label><select id="pay_method" name="method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</select></div>
        <F name="bankRef" label={t("Bank reference")} required={method === "BANK_TRANSFER"} /><F name="note" label={t("Payment notes")} />
        <div><label className="label" htmlFor="pay_type">{t("Payment type")}</label><select id="pay_type" name="payType" className="input" value={ptype} onChange={(e) => setPtype(e.target.value)}>{PAY_TYPE_OPTS.map((x) => <option key={x.v} value={x.v}>{t(x.l)}</option>)}</select></div>
        <div className="col-span-full">{money.confirm ? <label className="mt-1 flex items-center gap-2"><input type="checkbox" name="confirmNow" value="1" defaultChecked className="accent-navy" />{t("I checked the money: confirm it now")}</label> : <p className="hint">{t("The payment waits until accounting confirms it. Until then the balance does not change.")}</p>}</div>
      </>}
      <div className="col-span-full max-w-md rounded-md bg-sky p-3" aria-live="polite">
        {row(t("Original amount"), show(total))}{row(t("Additional amounts"), show(plus))}{row(t("Full updated amount"), show(full), "font-medium")}{row(t("Agreed advance"), show(agreedAdv), "text-mute")}{row(got && adv ? t("Total paid (advance)") : t("Total paid"), show(now))}{row(t("Remaining balance"), left !== null && left < 0n ? show(0n) : show(left), "mt-1 border-t border-line pt-1 font-semibold")}
        {left !== null && left < 0n && <p className="mt-1 text-xs">{t("The rest stays as an advance for this candidate.")}</p>}
        <p className="mt-1 text-xs text-mute">{t("The balance is calculated by the CRM from the recorded payments. It cannot be typed.")}</p>
      </div>
    </div>
  </section>;
}
