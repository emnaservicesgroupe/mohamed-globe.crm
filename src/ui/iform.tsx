"use client";
import { useState } from "react";
import { iformAction } from "@/app/actions";
import type { IFormChild, IFormVisa } from "@/db/schema";
import { ActionForm, F, Save, useT } from "./client";

type Opt = { v: string; l: string };
export type IFormValues = {
  previousStays: string | null; albaniaEntries: number | null; hadVisas: boolean | null; visaRefused: boolean | null; refusalNote: string | null;
  visas: IFormVisa[]; childrenInCare: boolean | null; underageChildren: number | null; kids: IFormChild[];
  spouseFirstName: string | null; spouseLastName: string | null; spouseBirthDate: string | null; spouseBirthPlace: string | null; version: number;
};
const blankVisa: IFormVisa = { country: null, issuedOn: null, expiresOn: null };
const yn = (b: boolean | null | undefined) => (b === null || b === undefined ? "" : b ? "1" : "0");

/** The I-Form answers that are not in the profile. Rows of visas and children can be added and removed. */
export function IFormEditor({ candidateId, v, countries, married }: { candidateId: string; v: IFormValues | null; countries: Opt[]; married: boolean }) {
  const t = useT(), yesNo = [{ v: "1", l: t("Yes") }, { v: "0", l: t("No") }];
  // Every row keeps its own key, so removing one row never mixes up what was typed in the others.
  const [visas, setVisas] = useState<(IFormVisa & { k: number })[]>((v?.visas.length ? v.visas : [blankVisa]).map((x, k) => ({ ...x, k })));
  const [kids, setKids] = useState<(IFormChild & { k: number })[]>((v?.kids ?? []).map((x, k) => ({ ...x, k }))), [next, setNext] = useState(100);
  const [hadVisas, setHadVisas] = useState(yn(v?.hadVisas)), [refused, setRefused] = useState(yn(v?.visaRefused)), [inCare, setInCare] = useState(yn(v?.childrenInCare));
  return (
    <ActionForm action={iformAction} className="space-y-5" label={t("I-Form answers")}>
      <input type="hidden" name="candidateId" value={candidateId} /><input type="hidden" name="version" value={v?.version ?? 0} />
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-navy">{t("Albania and visas")}</legend>
        <F name="previousStays" label={t("Previous stays in Albania?")} value={v?.previousStays} rows={2} wide hint={t("Write “No” if the candidate never stayed in Albania. Otherwise write when and why.")} />
        <F name="albaniaEntries" type="number" min="0" label={t("Number of previous entries in Albania")} value={v?.albaniaEntries} />
        <F name="hadVisas" label={t("Visas issued by Albania or other countries?")} value={hadVisas} options={yesNo} empty={t("Not answered")} onChange={setHadVisas} />
        <F name="visaRefused" label={t("Ever refused a visa?")} value={refused} options={yesNo} empty={t("Not answered")} onChange={setRefused} />
        {refused === "1" && <F name="refusalNote" label={t("Which country, when and why")} value={v?.refusalNote} />}
      </fieldset>
      {hadVisas !== "0" && <fieldset>
        <legend className="mb-2 font-semibold text-navy">{t("Visas of the past three years")}</legend>
        <p className="hint mb-2">{t("The first row is the first visa of the form, the second row the second visa. Upload the scans as “Previous visa copy” in Documents.")}</p>
        {visas.map((x, i) => <div key={x.k} className="mb-2 grid items-end gap-3 rounded-md border border-line p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <F name="visaCountry" label={t("Country of issue")} value={x.country} options={countries} empty="—" />
          <F name="visaIssued" type="date" label={t("Date of issue")} value={x.issuedOn} />
          <F name="visaExpires" type="date" label={t("Expiry date")} value={x.expiresOn} />
          <button type="button" className="btn btn-sm" onClick={() => setVisas(visas.filter((_, j) => j !== i))}>{t("Remove")}</button>
        </div>)}
        {visas.length < 10 && <button type="button" className="btn btn-sm" onClick={() => { setVisas([...visas, { ...blankVisa, k: next }]); setNext(next + 1); }}>+ {t("Add a visa")}</button>}
      </fieldset>}
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-navy">{t("Children")}</legend>
        <F name="childrenInCare" label={t("Children in the candidate's care?")} value={inCare} options={yesNo} empty={t("Not answered")} onChange={setInCare} />
        {inCare !== "0" && <F name="underageChildren" type="number" min="0" label={t("Number of underage children in care")} value={v?.underageChildren} />}
      </fieldset>
      {inCare !== "0" && <fieldset>
        {kids.map((x, i) => <div key={x.k} className="mb-2 grid items-end gap-3 rounded-md border border-line p-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
          <F name="kidLast" label={t("Surname")} value={x.lastName} />
          <F name="kidFirst" label={t("Name")} value={x.firstName} />
          <F name="kidBirth" type="date" label={t("Date of birth")} value={x.birthDate} />
          <F name="kidGender" label={t("Gender")} value={x.gender} options={[{ v: "MALE", l: t("Male") }, { v: "FEMALE", l: t("Female") }]} empty="—" />
          <button type="button" className="btn btn-sm" onClick={() => setKids(kids.filter((_, j) => j !== i))}>{t("Remove")}</button>
        </div>)}
        {kids.length < 20 && <button type="button" className="btn btn-sm" onClick={() => { setKids([...kids, { lastName: null, firstName: null, birthDate: null, gender: null, k: next }]); setNext(next + 1); }}>+ {t("Add a child")}</button>}
      </fieldset>}
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-navy">{t("Spouse")}</legend>
        {!married && <p className="hint col-span-full">{t("The profile does not say “married”. Leave these empty if there is no spouse.")}</p>}
        <F name="spouseFirstName" label={t("Spouse's first name")} value={v?.spouseFirstName} />
        <F name="spouseLastName" label={t("Spouse's family name")} value={v?.spouseLastName} />
        <F name="spouseBirthDate" type="date" label={t("Spouse's date of birth")} value={v?.spouseBirthDate} />
        <F name="spouseBirthPlace" label={t("Spouse's place of birth")} value={v?.spouseBirthPlace} />
      </fieldset>
      <Save />
    </ActionForm>
  );
}
