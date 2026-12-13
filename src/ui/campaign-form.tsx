"use client";
import { useState } from "react";
import { campaignAction } from "@/app/actions";
import { LOCALE_NAME } from "@/lib/labels";
import { ActionForm, F, Save, useT, type Opt } from "./client";
type C = Record<string, { subject: string; body: string } | undefined>;
export function CampaignForm({ id, name, content, filter, templates, lists }: { id?: string; name?: string; content: C; filter: Record<string, string>; templates: { name: string; content: C }[]; lists: { key: string; label: string; options: Opt[] }[] }) {
  const t = useT(), [c, setC] = useState(content), [v, setV] = useState(0);
  return <ActionForm action={campaignAction} className="space-y-4"><input type="hidden" name="id" value={id ?? ""} /><div className="card grid gap-3 sm:grid-cols-2"><F name="name" label={t("Name of the campaign (only you see it)")} value={name} required /><div><label className="label" htmlFor="tpl">{t("Start from a text")}</label><select id="tpl" className="input" defaultValue="" onChange={(e) => { const x = templates.find((q) => q.name === e.target.value); if (x) { setC(x.content); setV(v + 1); } }}><option value="">{t("Choose…")}</option>{templates.map((x) => <option key={x.name} value={x.name}>{t(x.name)}</option>)}</select></div></div>
    <div className="card"><h2 className="mb-1">{t("Who receives it")}</h2><p className="hint mb-3">{t("Leave everything empty for all candidates. Only people who agreed to e-mails receive it.")}</p><div className="grid-form">{lists.map((x) => <F key={x.key} name={x.key} label={x.label} value={filter[x.key]} options={x.options} empty={t("All")} />)}</div></div>
    <div className="card"><h2 className="mb-1">{t("Text")}</h2><p className="hint mb-3">{t("Each person gets their own language; if it is empty, English or another filled language is used. {a} becomes the first name, {b} the last name, {c} the reference.", { a: "{{first_name}}", b: "{{last_name}}", c: "{{reference}}" })}</p><div className="grid gap-4 lg:grid-cols-2">{["en", "ar", "fr", "sq"].map((l) => <fieldset key={`${l}${v}`} className="space-y-2 rounded-md border border-line p-3"><legend className="px-1 font-medium">{LOCALE_NAME[l]}</legend><F name={`subject_${l}`} label={t("Subject")} value={c[l]?.subject} /><F name={`body_${l}`} label={t("Text")} value={c[l]?.body} rows={8} /></fieldset>)}</div></div>
    <Save>{t("Save the draft")}</Save></ActionForm>;
}
