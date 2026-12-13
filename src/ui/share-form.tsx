"use client";
import { useState } from "react";
import { shareAction } from "@/app/actions";
import { ActionForm, Check, F, Save, useT, type Opt } from "./client";
export function ShareForm({ ids, employers, jobs, destinations, job }: { ids: string[]; employers: (Opt & { contact: string | null; email: string | null })[]; jobs: (Opt & { employer: string })[]; destinations: Opt[]; job?: string }) {
  const t = useT(), j0 = jobs.find((x) => x.v === job), [emp, setEmp] = useState(j0?.employer ?? ""), e = employers.find((x) => x.v === emp);
  return <ActionForm action={shareAction} className="space-y-3">{ids.map((x) => <input key={x} type="hidden" name="candidateIds" value={x} />)}<div className="grid gap-3 sm:grid-cols-2">
    <F name="title" label={t("Title that the employer sees")} value={j0?.l} required wide /><F name="employerId" label={t("Employer")} value={emp} options={employers} required onChange={setEmp} /><F key={`j${emp}`} name="jobId" label={t("Job")} value={j0?.employer === emp ? job : ""} options={jobs.filter((x) => x.employer === emp)} empty={t("No job yet")} />
    <F key={`c${emp}`} name="contactName" label={t("Contact person")} value={e?.contact} /><F key={`m${emp}`} name="contactEmail" type="email" label={t("E-mail")} value={e?.email} /><F name="destination" label={t("Destination")} options={destinations} /><F name="days" type="number" min="1" max="180" label={t("Works for how many days")} value="14" required />
    <F name="message" label={t("Message to the employer")} rows={3} wide /><F name="password" type="text" label={t("Password (optional)")} autoComplete="off" hint={t("Tell the employer by phone, not in the same e-mail")} /><div><Check name="requireOtp" label={t("Ask for a code sent by e-mail")} /><Check name="allowDownload" label={t("Allow download of photos and videos")} hint={t("Off is safer. A person can still take screenshots.")} /></div></div><Save>{t("Create the private link")}</Save></ActionForm>;
}
