"use client";
import { businessAction } from "@/app/actions";
import { BIZ_STATUS } from "@/lib/labels";
import { ActionForm, F, Save, useT, type Opt } from "./client";
export function BusinessForm({ kind, v = {}, countries, staff }: { kind: string; v?: Record<string, string | null>; countries: Opt[]; staff: Opt[] }) {
  const t = useT();
  return <ActionForm action={businessAction} className="card space-y-3"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={v.id ?? ""} /><div className="grid-form"><F name="name" label={t("Company name")} value={v.name} required /><F name="countryCode" label={t("Country")} value={v.countryCode} options={countries} /><F name="city" label={t("City")} value={v.city} /><F name="contactPerson" label={t("Contact person")} value={v.contactPerson} /><F name="email" type="email" label={t("E-mail")} value={v.email} /><F name="phone" type="tel" label={t("Phone")} value={v.phone} /><F name="whatsapp" type="tel" label="WhatsApp" value={v.whatsapp} /><F name="website" label={t("Website")} value={v.website} /><F name="address" label={t("Address")} value={v.address} />
    {kind === "employers" && <F name="industry" label={t("Industry")} value={v.industry} />}{kind === "recruiters" && <F name="professionsSupplied" label={t("Professions they supply")} value={v.professionsSupplied} />}
    <F name="status" label={t("Status")} value={v.status ?? "ACTIVE"} required options={Object.entries(BIZ_STATUS).map(([a, b]) => ({ v: a, l: t(b) }))} /><F name="followUpOn" type="date" label={t("Contact again on")} value={v.followUpOn} /><F name="assignedTo" label={t("Responsible employee")} value={v.assignedTo} options={staff} /><F name="notes" label={t("Internal notes")} value={v.notes} rows={3} wide /></div><Save /></ActionForm>;
}
