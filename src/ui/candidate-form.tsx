"use client";
import { useState } from "react";
import { candidateAction } from "@/app/actions";
import { AVAIL, GENDER, LANGS, LEVEL, LOCALE_NAME, MARITAL, SOURCE } from "@/lib/labels";
import { ActionForm, Check, F, Save, useLocale, useT, type Opt } from "./client";
import { langName } from "./kit";

export type FormLists = { countries: Opt[]; destinations: Opt[]; professions: Opt[]; departments: Opt[]; agencies: Opt[]; recruiters: Opt[]; staff: Opt[]; currencies: Opt[]; services?: (Opt & { country: string })[] };
type V = Record<string, unknown>;
export function CandidateForm({ v = {}, lists, professions = [], assign, agency }: { v?: V; lists: FormLists; professions?: string[]; assign: boolean; agency?: boolean }) {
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
