import { and, desc, eq, inArray, or } from "drizzle-orm";
import Link from "next/link";
import { assignAction, candidateStatusAction, cancelObligationAction, contactAction, draftInvoiceAction, removeDocAction, reviewDocAction, taskAction } from "@/app/actions";
import { load, staffPage } from "@/app/staff";
import { db, s } from "@/db";
import * as L from "@/lib/labels";
import type { Extraction } from "@/server/ai";
import { can, today } from "@/server/core";
import { listTasks } from "@/server/business";
import { ASKABLE_DOCS, candidateDocuments, DOC_CATEGORIES, PROCEDURE_DOCS, VIDEO_CATEGORIES, type DocCategory } from "@/server/files";
import { lastRequest } from "@/server/requests";
import { AskForm } from "@/ui/ask";
import { byCurrency, candidateAccount, paidBy } from "@/server/finance";
import { mapOptions, options } from "@/server/lists";
import { contactsOf } from "@/server/mail";
import { applicationDetail, fullName, missingFor, REQUIRED_DOCS, stageList } from "@/server/people";
import { candidateInScope } from "@/server/scope";
import { ApplicationForm, InterviewForm, ProcedureForm, StageForm } from "@/ui/application";
import { Act, ActionForm, Check, F, Pop, Save, Upload } from "@/ui/client";
import { Badge, Card, Country, countryName, day, Empty, Facts, Head, langName, AdvanceLine, Firm, Meter, Money, MoneySummary, Plan, Note, Pay, Photo, Status, str, Tabs, Tiles, time, type SP } from "@/ui/kit";
import { CopyRef, PrintButton } from "@/ui/candidate-head";
import { StageSteps } from "@/ui/stage-select";
import { stageTone } from "@/lib/stage";
import { AdjustForm, AdvanceInvoiceForm, PaymentForm, PlanForm, RefundForm } from "@/ui/money";
import { trim } from "@/lib/money";
import { History, Progress } from "@/ui/timeline";

const local = (d: Date | null) => (d ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Tirane", dateStyle: "short", timeStyle: "short" }).format(d).replace(" ", "T") : undefined);
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("candidates.edit", "candidates.view_all"), k = await load(candidateInScope(c, (await params).id)), tab = str((await searchParams).tab) ?? "overview", id = k.id, name = fullName(k);
  const [acc, docs, miss, stages, o, [prof], extra, tasks] = await Promise.all([candidateAccount(c, id), candidateDocuments(id), missingFor(db, k), stageList(), options(t, l), k.mainProfessionId ? db.select().from(s.professions).where(eq(s.professions.id, k.mainProfessionId)) : [], db.select({ n: s.professions.name, id: s.professions.id }).from(s.candidateProfessions).innerJoin(s.professions, eq(s.professions.id, s.candidateProfessions.professionId)).where(eq(s.candidateProfessions.candidateId, id)), listTasks(c, { candidateId: id, status: "OPEN" })]);
  const seeFirms = can(c, "partners.view"), empIds = [...new Set(acc.applications.map((a) => a.employerId).filter((x): x is string => !!x))];
  const [rec] = k.recruiterId ? await db.select().from(s.recruiters).where(eq(s.recruiters.id, k.recruiterId)) : [], [agy] = k.agencyId ? await db.select().from(s.agencies).where(eq(s.agencies.id, k.agencyId)) : [], emps = empIds.length ? await db.select().from(s.employers).where(inArray(s.employers.id, empIds)) : [];
  const pick = (list: { v: string; l: string }[], v: string | null) => list.find((x) => x.v === v)?.l ?? null, edit = can(c, "candidates.edit"), priv = can(c, "documents.private"), costs = acc.costs, ex = k.extraction as (Extraction & { dropped?: string[] }) | null;
  const base = `/candidates/${id}`, income = acc.obligations.filter((x) => x.direction === "IN"), cost = acc.obligations.filter((x) => x.direction === "OUT" && x.partyType === "SUPPLIER"), mine = income.filter((x) => x.partyType === "CANDIDATE" && x.status === "ACTIVE");
  const due = byCurrency(mine).filter((x) => Number(x.balance) > 0), canPay = can(c, "finance.record"), seePay = canPay || can(c, "finance.view"), confirm = can(c, "finance.confirm");
  const payPop = canPay && k.status !== "ARCHIVED" && <>{(due.length ? due : [{ currency: undefined, balance: "0" }]).map((x) => <Pop key={x.currency ?? "x"} className="btn btn-gold" label={`+ ${t("Add new payment")}` + (due.length > 1 ? ` (${x.currency})` : "")} title={`${t("Payment from")} ${name}`}><PaymentForm party="CANDIDATE" partyId={id} accounts={o.accounts} currency={x.currency} amount={x.currency && trim(x.balance)} day={today()} staff={o.staff} confirm={confirm} onlyListed={false} advanceBox /></Pop>)}{can(c, "partners.view") && <Pop wide className="btn" label={t("Advance from a company")} title={`${t("A company pays for")} ${name}`}><PaymentForm parties={{ AGENCY: o.agencies, EMPLOYER: o.employers, SUPPLIER: o.recruiters }} forCandidate={id} accounts={o.accounts} day={today()} staff={o.staff} confirm={confirm} /></Pop>}</>;
  // ---- what the new overview needs ----
  const stageOpts = stages.filter((x) => x.active).map((x) => ({ v: x.code, l: t(x.name), kind: x.kind, sort: x.sort })), mains = stageOpts.filter((x) => x.kind === "MAIN").sort((a, b) => a.sort - b.sort);
  const move = can(c, "applications.edit") && k.status === "ACTIVE", upload = can(c, "documents.upload") && k.status !== "ARCHIVED", latest = acc.applications.at(-1);
  const stepOf = (a: { stage: string; resumeStage: string | null }) => { const cur = stageOpts.find((x) => x.v === a.stage), at = cur?.kind === "MAIN" ? cur.v : (a.resumeStage ?? "NEW"); return Math.max(0, mains.findIndex((x) => x.v === at)); };
  const progress = latest ? (latest.stage === "COMPLETED" ? 100 : ((stepOf(latest) + 1) / Math.max(1, mains.length)) * 100) : 0;
  const profile: [string, unknown][] = [["Photo", k.photoDocId], ["Date of birth", k.dateOfBirth], ["Gender", k.gender], ["Nationality", k.nationality], ["Phone", k.phone], ["E-mail", k.email], ["Marital status", k.maritalStatus], ["Country of residence", k.residenceCountry], ["City", k.city], ["Passport number", k.passportNo], ["Passport expiry date", k.passportExpiresOn], ["Main profession", k.mainProfessionId], ["Years of experience", k.yearsExperience], ["Languages", k.languages.length || null], ["Education", k.education], ["Availability", k.availability], ["Preferred country", k.preferredDestination]];
  const gaps = profile.filter(([, v]) => v === null || v === undefined || v === ""), complete = ((profile.length - gaps.length) / profile.length) * 100;
  const soon = new Date(); soon.setDate(soon.getDate() + 180);
  const passportLate = k.passportExpiresOn ? (k.passportExpiresOn < today() ? "Expired" : k.passportExpiresOn <= soon.toISOString().slice(0, 10) ? "Expires within 6 months" : null) : null;
  const docCount = { APPROVED: docs.filter((d) => d.status === "APPROVED").length, PENDING: docs.filter((d) => d.status === "PENDING").length, REJECTED: docs.filter((d) => d.status === "REJECTED").length };
  const nextStage = latest && ["REJECTED", "CANCELLED", "COMPLETED"].includes(latest.stage) ? null : latest && mains[stepOf(latest) + 1];
  const next: { text: React.ReactNode; href?: string; tone?: "red" | "amber" }[] = [
    ...(k.status === "DRAFT" ? [{ text: t("Check the details and accept the file"), href: `${base}/edit`, tone: "amber" as const }] : []),
    ...(passportLate ? [{ text: `${t("Passport")}: ${t(passportLate)}`, href: `${base}/edit`, tone: "red" as const }] : []),
    ...(!acc.applications.length ? [{ text: t("Create the first application"), href: `${base}?tab=applications` }] : []),
    ...(miss.docs.length ? [{ text: `${t("Upload the missing documents")}: ${miss.docs.map((d) => t(DOC_CATEGORIES[d as DocCategory].label)).join(", ")}`, href: `${base}?tab=documents`, tone: "amber" as const }] : []),
    ...(acc.missing.length ? [{ text: t("Price not set – needs manager"), href: `${base}?tab=money`, tone: "amber" as const }] : []),
    ...(canPay ? due.map((x) => ({ text: <>{t("Balance to collect")}: <Money v={x.balance} c={x.currency} /></>, href: `${base}?tab=money` })) : []),
    ...(tasks.length ? [{ text: t("{n} open tasks", { n: tasks.length }), href: `${base}?tab=messages` }] : []),
    ...(nextStage ? [{ text: `${t("Next step")}: ${nextStage.l}` }] : []),
  ];
  // Documents by type, newest first: what is accepted, what waits, what was refused, what is still missing.
  const byCat = (cat: string) => docs.filter((d) => d.category === cat).sort((a, b) => +b.createdAt - +a.createdAt);
  const stateOf = (cat: string) => { const list = byCat(cat), ok = list.find((d) => d.status === "APPROVED"), wait = list.find((d) => d.status === "PENDING"); return ok ? { s: "APPROVED" as const, d: ok, wait } : wait ? { s: "PENDING" as const, d: wait } : list[0] ? { s: "REJECTED" as const, d: list[0] } : { s: "MISSING" as const, d: null }; };
  const seeDoc = (d: { category: string; uploadedBy: string | null }) => !(DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER).private || priv || d.uploadedBy === c.user.id;
  const review = can(c, "documents.review"), ask = upload && can(c, "comms.send") && (k.email || k.phone || k.whatsapp), lastAsk = tab === "overview" ? await lastRequest(id) : null;
  const askPop = ask && <Pop wide className="btn btn-main" label={t("Ask the candidate")} title={t("Ask for the missing documents")}><AskForm candidateId={id} email={k.email} phone={k.whatsapp || k.phone} locale={k.preferredLocale} last={lastAsk ? `${time(lastAsk.createdAt, l)} (${lastAsk.revokedAt ? t("stopped") : lastAsk.expiresAt < new Date() ? t("expired") : t("works until {date}", { date: time(lastAsk.expiresAt, l) })})` : null} docs={ASKABLE_DOCS.map((v) => ({ v, l: t(DOC_CATEGORIES[v].label), missing: stateOf(v).s === "MISSING" && ([...miss.docs, ...VIDEO_CATEGORIES] as string[]).includes(v) }))} /></Pop>;
  const docRow = (cat: DocCategory, hint?: string) => {
    const st = stateOf(cat), d = st.d, look = { APPROVED: "border-green-200 bg-green-50", PENDING: "border-amber-200 bg-amber-50", REJECTED: "border-red-200 bg-red-50", MISSING: "border-red-200 bg-red-50" }[st.s];
    const icon = { APPROVED: ["bg-green-600", "✓"], PENDING: ["bg-amber-500", "…"], REJECTED: ["bg-red-600", "!"], MISSING: ["bg-red-600", "✕"] }[st.s], label = t(DOC_CATEGORIES[cat].label);
    return <li key={cat} className={`rounded-lg border px-3 py-2 ${look}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs text-white ${icon[0]}`}>{icon[1]}</span>
        <span className="min-w-0 flex-1">{d && seeDoc(d) ? <a className={`link ${st.s === "APPROVED" ? "" : "text-red-800"}`} href={`/api/files/${d.id}`} target="_blank" rel="noreferrer">{label}</a> : <span className={st.s === "APPROVED" ? "" : "font-medium text-red-800"}>{label}</span>}
          <span className="block text-xs text-mute">{t({ APPROVED: "Accepted", PENDING: "Waiting for review", REJECTED: "Refused, send a new one", MISSING: "Missing" }[st.s])}{d && ` · ${time(d.createdAt, l)}`}{hint && ` · ${hint}`}</span>
          {st.s === "REJECTED" && d?.reviewNote && <span className="block text-xs text-red-800" dir="auto">{d.reviewNote}</span>}</span>
        {st.s === "PENDING" && review && d && <><Act action={reviewDocAction} data={{ id: d.id, to: "APPROVED" }} className="btn btn-sm">{t("Accept")}</Act><Act action={reviewDocAction} data={{ id: d.id, to: "REJECTED" }} reason={t("Why is it refused?")} className="btn btn-sm btn-red">{t("Refuse")}</Act></>}
        {(st.s === "MISSING" || st.s === "REJECTED") && upload && <Upload data={{ ownerType: "CANDIDATE", ownerId: id, category: cat }} accept={DOC_CATEGORIES[cat].kind === "video" ? ".mp4,.mov,.webm" : DOC_CATEGORIES[cat].kind === "image" ? ".jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png"} label={t("Upload")} small />}
      </div>
    </li>;
  };
  const activity = tab === "overview" ? await db.select().from(s.auditLogs).where(inArray(s.auditLogs.entityId, [id, ...acc.applications.map((a) => a.id), ...docs.map((d) => d.id)])).orderBy(desc(s.auditLogs.id)).limit(5) : [];
  const tabs = [["overview", t("Overview")], ["documents", t("Documents"), docs.length], ["applications", t("Applications"), acc.applications.length], ...(acc.hidden ? [] : [["money", t("Financial history")]]), ["messages", t("Messages and tasks"), tasks.length], ["history", t("History")]] as [string, string, number?][];
  return (
    <>
      <div className="card mb-4">
        <div className="flex flex-wrap items-start gap-5">
          <div className="flex flex-col items-center gap-2">
            <Photo doc={k.photoDocId} name={name} size={112} />
            {upload && <Upload data={{ ownerType: "CANDIDATE", ownerId: id, category: "PHOTO" }} accept=".jpg,.jpeg,.png" label={t(k.photoDocId ? "Change photo" : "Add a photo")} small />}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className="text-2xl font-bold text-navy" dir="auto">{name}</h1><CopyRef v={k.ref} /></div>
            <div className="flex flex-wrap items-center gap-2">{latest && <Badge tone={stageTone(latest.stage)}>{t(stages.find((x) => x.code === latest.stage)?.name ?? latest.stage)}</Badge>}<Status t={t} code={k.status} map={{ ACTIVE: "Active", DRAFT: "Draft", ARCHIVED: "Archived" }} />{k.isTest && <Badge tone="gold">{t("TEST")}</Badge>}</div>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-mute">{prof && <span>{t(prof.name)}</span>}{k.nationality && <Country code={k.nationality} l={l} />}{k.yearsExperience !== null && <span>{t("{n} years", { n: k.yearsExperience })}</span>}<span>{agy ? `${t("Agency")}: ${agy.name}` : `${t("Source")}: ${t(L.SOURCE[k.sourceType])}`}</span><span>{t("Registered")}: {time(k.createdAt, l)}</span></p>
            <div className="flex flex-wrap gap-2 pt-1">
              {payPop}
              {k.phone && <a className="btn" href={`tel:${k.phone}`}>{t("Call")}</a>}
              {(k.whatsapp || k.phone) && <a className="btn" href={`https://wa.me/${(k.whatsapp || k.phone)!.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp</a>}
              {k.email && <a className="btn" href={`mailto:${k.email}`}>{t("E-mail")}</a>}
              {edit && <Link className="btn" href={`${base}/edit`}>{t("Edit profile")}</Link>}
              {upload && <Link className="btn" href={`${base}?tab=documents`}>{t("Upload document")}</Link>}
              {move && <Link className="btn" href={`${base}?tab=applications`}>{t("New application")}</Link>}
              {k.status === "ACTIVE" && k.shareConsent && can(c, "sharing.manage") && <Link className="btn" href={`/sharing/new?ids=${id}`}>{t("Share with an employer")}</Link>}
              <PrintButton label={t("Print")} />
              {k.status !== "ARCHIVED" && can(c, "candidates.archive") && <Act action={candidateStatusAction} data={{ id, to: "ARCHIVED" }} reason={t("Archive this candidate")} className="btn btn-red">{t("Archive")}</Act>}
              {k.status === "ARCHIVED" && can(c, "candidates.archive") && <Act action={candidateStatusAction} data={{ id, to: "ACTIVE" }} className="btn">{t("Restore")}</Act>}
            </div>
          </div>
          <div className="w-full space-y-4 sm:w-64">
            <Meter label={t("Progress")} pct={progress} tone="bg-navy" />
            <Meter label={t("Profile completeness")} pct={complete} />
          </div>
        </div>
      </div>
      {k.status === "DRAFT" && <div className="mb-4"><Note><div className="flex flex-wrap items-center gap-3"><span className="flex-1">{t(k.draftOrigin === "AI" ? "The AI prepared this file from documents. Compare every detail with the documents, then accept it." : "An agency sent this candidate. Check the details, then accept.")}</span>{edit && <><Link className="btn btn-sm" href={`${base}/edit`}>{t("Correct")}</Link><Act action={candidateStatusAction} data={{ id, to: "ACTIVE" }} className="btn btn-sm btn-main">{t("I checked it: accept")}</Act></>}</div></Note></div>}
      {k.status === "ARCHIVED" && <div className="mb-4"><Note tone="grey">{t("Archived")}: {k.archiveReason}</Note></div>}
      <Tabs now={tab} items={tabs.map(([key, label, n]) => ({ key, label, n, href: `${base}?tab=${key}` }))} />

      {tab === "overview" && <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {acc.applications.length ? acc.applications.slice(-3).reverse().map((a) => <Card key={a.id} title={<span className="inline-flex flex-wrap items-center gap-2">{t("Progress")} · <Country code={a.destination} l={l} /><span className="num text-xs font-normal text-mute">{a.ref}</span></span>} right={<span className="flex items-center gap-3"><Badge tone={stageTone(a.stage)}>{t(stages.find((x) => x.code === a.stage)?.name ?? a.stage)}</Badge><Link className="link" href={`${base}?tab=applications`}>{t("Details")}</Link></span>}>
            <p className="mb-3 text-sm text-mute">{t(move ? "Where this application is, from the first contact to arrival. Click a step to move it there." : "Where this application is, from the first contact to arrival.")}</p>
            <StageSteps id={a.id} now={a.stage} resume={a.resumeStage} stages={stageOpts} move={move} label={`${name} · ${a.ref}`} />
          </Card>) : <Card title={t("Progress")}><Empty action={move ? <Link className="btn btn-main" href={`${base}?tab=applications`}>{t("New application")}</Link> : undefined}>{t("No application yet.")}</Empty></Card>}
          <Card title={t("Required documents")} right={<Badge tone={miss.docs.length ? "red" : "green"}>{t("{a} of {b} in the file", { a: REQUIRED_DOCS.length - miss.docs.length, b: REQUIRED_DOCS.length })}</Badge>}>
            {miss.docs.length > 0 && <p className="mb-2 text-sm text-mute">{t("{n} missing", { n: miss.docs.length })}</p>}
            <Meter pct={((REQUIRED_DOCS.length - miss.docs.length) / REQUIRED_DOCS.length) * 100} tone={miss.docs.length ? "bg-gold" : "bg-green-600"} />
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{[...REQUIRED_DOCS, "BIRTH_CERTIFICATE" as const].map((cat) => docRow(cat as DocCategory))}</ul>
            {miss.fields.length > 0 && <p className="mt-3 text-sm"><b>{t("Still missing")}:</b> {miss.fields.map((f) => t(f)).join(", ")}</p>}
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">{lastAsk && <span className="me-auto text-xs text-mute">{t("Last link sent")}: {time(lastAsk.createdAt, l)}</span>}<Link className="btn" href={`${base}?tab=documents`}>{t("All documents")}</Link>{askPop}</div>
          </Card>
          <Card title={t("Procedure documents")} right={<span className="text-xs text-mute">{t("{a} of {b} accepted", { a: PROCEDURE_DOCS.filter((x) => stateOf(x).s === "APPROVED").length, b: PROCEDURE_DOCS.length })}</span>}>
            <p className="mb-3 text-sm text-mute">{t("Upload each paper when it is ready. It waits for review until a manager accepts it.")}</p>
            <ul className="grid gap-2 sm:grid-cols-2">{PROCEDURE_DOCS.map((cat) => docRow(cat))}</ul>
          </Card>
          <Card title={t("Videos")} right={<span className="text-xs text-mute">{t("Employers only see accepted videos.")}</span>}>
            <div className="grid gap-3 sm:grid-cols-2">{VIDEO_CATEGORIES.map((cat) => { const st = stateOf(cat), d = st.d; return <div key={cat} className="space-y-2">
              {d && seeDoc(d) && d.mime.startsWith("video/") ? <video controls preload="metadata" className="aspect-video w-full rounded-lg bg-black" src={`/api/files/${d.id}`} aria-label={t(DOC_CATEGORIES[cat].label)} /> : <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-line bg-gray-50 text-mute">{t("No video yet")}</div>}
              <ul>{docRow(cat)}</ul>
            </div>; })}</div>
          </Card>
          <Card title={t("Assignment")}>
            <p className="mb-3 text-sm text-mute">{t("Who brought this candidate, who looks after them, and which employer they are applied to.")}</p>
            {edit && k.status !== "ARCHIVED" ? <ActionForm action={assignAction} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={k.version} />
              <F name="sourceType" label={t("Source")} value={k.sourceType} options={mapOptions(t, L.SOURCE)} required />
              <F name="agencyId" label={t("Agency")} value={k.agencyId} options={o.agencies} />
              <F name="recruiterId" label={t("Recruitment company")} value={k.recruiterId} options={o.recruiters} />
              <F name="assignedTo" label={t("Responsible employee")} value={k.assignedTo} options={o.staff} />
              <F name="departmentId" label={t("Department")} value={k.departmentId} options={o.departments} />
              <div className="flex items-end"><Save>{t("Save assignment")}</Save></div>
            </ActionForm> : <Facts cols={3} rows={[[t("Source"), t(L.SOURCE[k.sourceType])], [t("Responsible employee"), pick(o.staff, k.assignedTo)], [t("Department"), pick(o.departments, k.departmentId)]]} />}
            <div className="mt-4 grid gap-4 border-t border-line pt-3 sm:grid-cols-3">
              <div><div className="mb-1 text-xs text-mute">{t("Recruitment company")}</div>{rec ? <Firm name={rec.name} logo={rec.logoDocId} href={seeFirms ? `/partners/recruiters/${rec.id}` : null} /> : <span className="text-mute">—</span>}</div>
              <div><div className="mb-1 text-xs text-mute">{t("Agency")}</div>{agy ? <Firm name={agy.name} logo={agy.logoDocId} href={seeFirms ? `/partners/agencies/${agy.id}` : null} /> : <span className="text-mute">—</span>}</div>
              <div><div className="mb-1 text-xs text-mute">{t(emps.length > 1 ? "Employers" : "Employer")}</div>{emps.length ? <span className="flex flex-col gap-2">{emps.map((e) => <Firm key={e.id} name={e.name} logo={e.logoDocId} href={seeFirms ? `/partners/employers/${e.id}` : null} label={acc.applications.filter((a) => a.employerId === e.id).map((a) => a.ref).join(", ")} />)}</span> : <span className="text-mute">{t("Not applied to an employer yet")}</span>}</div>
            </div>
            {k.notes && <p dir="auto" className="mt-3 rounded bg-sky p-2 whitespace-pre-wrap">{k.notes}</p>}
          </Card>
          <Card title={t("Personal details")}><Tiles empty={t("Not provided")} rows={[[t("Date of birth"), k.dateOfBirth && day(k.dateOfBirth, l)], [t("Place of birth"), k.placeOfBirth], [t("Gender"), k.gender && t(L.GENDER[k.gender])], [t("Marital status"), k.maritalStatus && t(L.MARITAL[k.maritalStatus])], [t("Nationality"), k.nationality && <Country code={k.nationality} l={l} />], [t("Country of residence"), k.residenceCountry && <Country code={k.residenceCountry} l={l} />], [t("Phone"), k.phone && <a className="link num" href={`tel:${k.phone}`}>{k.phone}</a>], ["WhatsApp", k.whatsapp && <span className="num">{k.whatsapp}</span>], [t("E-mail"), k.email && <a className="link" href={`mailto:${k.email}`}>{k.email}</a>], [t("City"), k.city], [t("Address"), k.address], [t("Father's name"), k.fatherName], [t("Mother's name"), k.motherName]]} /></Card>
          <Card title={t("Work")}><Tiles empty={t("Not provided")} rows={[[t("Main profession"), prof && t(prof.name)], [t("Other professions"), extra.filter((x) => x.id !== k.mainProfessionId).map((x) => t(x.n)).join(", ")], [t("Years of experience"), k.yearsExperience], [t("Languages"), k.languages.map((x) => `${langName(x.code, l)} (${t(L.LEVEL[x.level] ?? x.level)})`).join(", ")], [t("Skills"), k.skills.join(", ")], [t("Availability"), k.availability && t(L.AVAIL[k.availability])], [t("Preferred country"), k.preferredDestination && <Country code={k.preferredDestination} l={l} />], [t("Preferred position"), k.preferredPosition], [t("Expected salary per month"), k.expectedSalary && k.expectedSalaryCurrency && <Money v={k.expectedSalary} c={k.expectedSalaryCurrency} />]]} />{[["Work experience", k.experience], ["Education", k.education], ["Certificates", k.certificates]].map(([a, b]) => b && <div key={a} className="mt-3"><div className="text-xs text-mute">{t(a!)}</div><p dir="auto" className="whitespace-pre-wrap">{b}</p></div>)}</Card>
          {ex?.files && <Card title={t("What the AI read")}><div className="scroll-x"><table className="tbl"><thead><tr><th>{t("Field")}</th><th>{t("Value")}</th><th>{t("Confidence")}</th><th>{t("From")}</th></tr></thead><tbody>{Object.entries(ex.fields).map(([f, v]) => v && (f !== "passportNo" || priv) && <tr key={f}><td>{f}</td><td dir="auto">{v.value}{ex.dropped?.includes(f) && <span className="block text-xs text-amber-900">{t("Not used: it does not fit the field")}</span>}</td><td><Badge tone={v.confidence === "HIGH" ? "green" : v.confidence === "MEDIUM" ? "amber" : "red"}>{t({ HIGH: "High", MEDIUM: "Medium", LOW: "Low" }[v.confidence])}</Badge>{v.check && <span className="block text-xs text-mute">{t(v.check === "MRZ_OK" ? "Proved by the passport check digits" : "Does not match the passport check digits")}</span>}</td><td>{v.from}</td></tr>)}</tbody></table></div>{ex.conflicts.length > 0 && priv && <p className="mt-2 text-red-700">{t("The documents disagree")}: {ex.conflicts.join("; ")}</p>}{ex.files.flatMap((f) => f.problems.map((p) => <p key={f.name + p} className="mt-1 text-xs text-amber-900" dir="auto">{f.name}: {t(p)}</p>))}</Card>}
          <div className="grid gap-4 md:grid-cols-2">
            <Card title={t("Profile completeness")}>
              <Meter pct={complete} />
              {gaps.length ? <><p className="mt-3 text-sm text-mute">{t("Missing")}:</p><ul className="mt-2 flex flex-wrap gap-2">{gaps.map(([f]) => <li key={f} className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 text-sm text-golddark">{t(f)}</li>)}</ul></> : <p className="mt-3 text-green-800">{t("The profile is complete.")}</p>}
              {edit && gaps.length > 0 && <Link className="btn btn-gold mt-4" href={`${base}/edit`}>{t("Complete the profile")}</Link>}
            </Card>
            <Card title={t("Documents")} right={<Link className="link" href={`${base}?tab=documents`}>{t("See all")}</Link>}>
              <div className="grid grid-cols-3 gap-2 text-center">{([["APPROVED", "approved", "bg-green-50 text-green-800"], ["PENDING", "waiting for review", "bg-amber-50 text-amber-900"], ["REJECTED", "rejected", "bg-red-50 text-red-800"]] as const).map(([k2, label, cls]) => <Link key={k2} href={`${base}?tab=documents`} className={`rounded-lg px-2 py-4 ring-1 ring-transparent hover:ring-gold ${cls}`}><div className="num text-2xl font-bold">{docCount[k2]}</div><div className="text-xs">{t(label)}</div></Link>)}</div>
              {passportLate && <p className="mt-3 text-sm text-red-800">{t("Passport")}: {t(passportLate)}</p>}
            </Card>
            <Card title={t("Latest activity")} right={<Link className="link" href={`${base}?tab=history`}>{t("See all")}</Link>}>
              {activity.length ? <ol className="space-y-3">{activity.map((x) => <li key={x.id} className="border-s-2 border-gold ps-3"><div className="font-medium">{x.action.replace(/_/g, " ").toLowerCase().replace(/^./, (m) => m.toUpperCase())}</div><div className="text-xs text-mute">{time(x.at, l)} · {x.actorLabel}</div>{x.summary && <div className="text-sm" dir="auto">{x.summary}</div>}</li>)}</ol> : <p className="text-mute">{t("Nothing yet.")}</p>}
            </Card>
            <Card title={t("Consent and privacy")}>
              <Tiles cols={2} empty={t("Not provided")} rows={[[t("Employers may see the profile"), <span key="a" className={k.shareConsent ? "text-green-800" : "text-red-800"}>{k.shareConsent ? t("Yes") : t("No")}</span>], [t("Receives e-mail news"), <span key="b" className={k.emailConsent && !k.unsubscribedAt ? "text-green-800" : "text-red-800"}>{k.emailConsent && !k.unsubscribedAt ? t("Yes") : t("No")}</span>], [t("Added on"), time(k.createdAt, l)], [t("Responsible employee"), pick(o.staff, k.assignedTo)]]} />
            </Card>
          </div>
        </div>
        <div className="space-y-4">
          <Card title={t("Next best action")}>
            {next.length ? <ul className="space-y-2">{next.slice(0, 5).map((x, i) => <li key={i} className={`rounded-lg border px-3 py-2 text-sm ${x.tone === "red" ? "border-red-200 bg-red-50 text-red-900" : x.tone === "amber" ? "border-amber-200 bg-amber-50 text-amber-950" : "border-line bg-sky/60"}`}>{x.href ? <Link className="flex items-center justify-between gap-2 font-medium" href={x.href}><span>{x.text}</span><span aria-hidden>→</span></Link> : <span className="font-medium">{x.text}</span>}</li>)}</ul> : <p className="text-green-800">{t("Nothing waiting. Everything is up to date.")}</p>}
          </Card>
          {!acc.hidden && <Card title={t("Money")} right={<Link className="link" href={`${base}?tab=money`}>{t("Details")}</Link>}>
            {acc.missing.length > 0 && <div className="mb-2"><Note>{t("Price not set")}: {acc.missing.map((m) => `${m.ref} (${t(L.PLAN_PARTY[m.party])})`).join(", ")}. {t("The manager must set it.")}</Note></div>}
            {acc.summary.length > 0 && <Link href={`${base}?tab=money`} className="mb-3 block rounded-md ring-1 ring-transparent hover:ring-gold [&_.grid]:!grid-cols-1"><MoneySummary rows={acc.summary} t={t} /></Link>}
            {!income.length && !cost.length && !acc.missing.length && <p className="text-mute">{t("No amounts yet.")}</p>}            <table className="w-full"><tbody className="[&_td]:py-1">
                {income.filter((x) => x.partyType === "EMPLOYER" && x.status === "ACTIVE").map((x) => <tr key={x.id}><td className="text-mute">{t("Employer fee")}</td><td className="text-end">{x.mode === "FREE" ? <Pay t={t} code="FREE" /> : <Money v={x.amount} c={x.currency} />}</td></tr>)}
              {costs && byCurrency(cost).map((x) => [["Purchase price", x.charged], ["Paid to the recruitment company", x.settled], ["Still to pay", x.balance]].map(([a, v]) => <tr key={`c${x.currency}${a}`} className={a === "Purchase price" ? "border-t border-line" : ""}><td className="text-mute">{t(a)}</td><td className="text-end"><Money v={v} c={x.currency} /></td></tr>))}
              {costs && acc.profit.map((x) => [["Expected profit", x.expected], ["Profit so far (cash)", x.cash]].map(([a, v]) => <tr key={`p${x.currency}${a}`} className={a === "Expected profit" ? "border-t border-line" : ""}><td className="text-mute">{t(a)}</td><td className="text-end"><Money v={v} c={x.currency} strong /></td></tr>))}
            </tbody></table>
          </Card>}
          <Card title={t("Passport")} right={k.passportVerified ? <Badge tone="green">{t("Checked")}</Badge> : <Badge tone="amber">{t("Not checked")}</Badge>}><Facts cols={1} rows={[[t("Passport number"), priv ? k.passportNo && <span className="num">{k.passportNo}</span> : k.passportNo ? "••••••" : null], [t("Issue date"), day(k.passportIssuedOn, l)], [t("Expiry date"), k.passportExpiresOn ? <span className={k.passportExpiresOn < today() ? "font-semibold text-red-700" : ""}>{day(k.passportExpiresOn, l)}{k.passportExpiresOn < today() && ` · ${t("Expired")}`}</span> : null], [t("Issuing country"), k.passportIssuingCountry && <Country code={k.passportIssuingCountry} l={l} />]]} /></Card>
        </div>
      </div>}
      {tab === "documents" && <Card title={t("Documents and videos")}>
        {can(c, "documents.upload") && <div className="mb-4 rounded-md bg-sky p-3"><Upload data={{ ownerType: "CANDIDATE", ownerId: id }} multiple label={t("Choose files")} accept=".pdf,.jpg,.jpeg,.png,.mp4,.mov,.webm" categories={Object.entries(DOC_CATEGORIES).filter(([x]) => !["LOGO", "AGREEMENT", "PURCHASE_INVOICE", "PAYMENT_EVIDENCE"].includes(x)).map(([v, x]) => ({ v, l: t(x.label) }))} /><p className="hint">{t("PDF, JPG and PNG up to 25 MB; videos up to 300 MB. Employers only see approved photos and videos.")}</p></div>}
        {docs.length ? <ul className="grid gap-3 md:grid-cols-2">{docs.map((d) => { const def = DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER, see = !def.private || priv || d.uploadedBy === c.user.id; return <li key={d.id} className="rounded-md border border-line p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="font-medium">{t(def.label)}</div><div className="truncate text-xs text-mute" dir="auto">{d.fileName} · {(d.size / 1048576).toFixed(1)} MB</div><div className="text-xs text-mute">{d.uploadedLabel} · {time(d.createdAt, l)}</div></div><Status t={t} code={d.status} map={L.DOC_STATUS} /></div>
          {d.reviewNote && <p className="mt-1 text-xs text-red-700">{d.reviewNote}</p>}
          {see && d.mime.startsWith("video/") && <video controls preload="metadata" className="mt-2 max-h-64 w-full rounded bg-black" src={`/api/files/${d.id}`} />}
          {see && d.category === "PHOTO" && <Photo doc={d.id} name={name} size={96} />}
          <div className="mt-2 flex flex-wrap gap-2">{see ? <><a className="btn btn-sm" href={`/api/files/${d.id}`} target="_blank" rel="noreferrer">{t("Open")}</a><a className="btn btn-sm" href={`/api/files/${d.id}?download`}>{t("Download")}</a></> : <span className="text-xs text-mute">{t("Private document")}</span>}
            {can(c, "documents.review") && see && <>{d.status !== "APPROVED" && <Act action={reviewDocAction} data={{ id: d.id, to: "APPROVED" }}>{t("Approve")}</Act>}{d.status === "PENDING" && <Act action={reviewDocAction} data={{ id: d.id, to: "REJECTED" }} reason={t("Reject this file")}>{t("Reject")}</Act>}<Act action={removeDocAction} data={{ id: d.id }} reason={t("Remove this file")} className="btn btn-sm btn-red">{t("Remove")}</Act></>}</div></li>; })}</ul> : <Empty>{t("No files yet.")}</Empty>}
      </Card>}

      {tab === "applications" && await (async () => {
        const jobs = await db.select({ id: s.jobs.id, title: s.jobs.title, destination: s.jobs.destination, employerId: s.jobs.employerId, e: s.employers.name }).from(s.jobs).innerJoin(s.employers, eq(s.employers.id, s.jobs.employerId)).where(eq(s.jobs.status, "OPEN"));
        const lists = { ...o, jobs: jobs.map((j) => ({ v: j.id, l: `${j.title} · ${j.e}`, country: j.destination, employer: j.employerId })) }, may = can(c, "applications.edit"), price = can(c, "finance.price"), assign = can(c, "candidates.view_all");
        const list = await Promise.all([...acc.applications].reverse().map((a) => applicationDetail(c, a.id)));
        return <div className="space-y-4">
          {may && k.status !== "ARCHIVED" && <Pop wide className="btn btn-main" label={t("New application")} title={`${t("New application")}: ${name}`}><ApplicationForm candidateId={id} lists={lists} price={price} assign={assign} v={{ agencyId: k.agencyId, recruiterId: k.recruiterId, professionId: k.mainProfessionId, assignedTo: k.assignedTo, destination: k.preferredDestination }} /></Pop>}
          {!list.length && <Empty>{t("No applications yet.")}</Empty>}
          {list.map(({ application: a, history, interviews, procedures }) => { const main = stages.filter((x) => x.kind === "MAIN" && x.active), nx = main[main.findIndex((x) => x.code === a.stage) + 1]; return <Card key={a.id} title={<span className="inline-flex flex-wrap items-center gap-2"><Country code={a.destination} l={l} /><span className="num text-xs font-normal text-mute">{a.ref}</span></span>} right={may && <Pop wide className="btn btn-sm" label={t("Edit")} title={`${a.ref} · ${countryName(a.destination, l)}`}><ApplicationForm candidateId={id} lists={lists} price={price} assign={assign} v={{ id: a.id, destination: a.destination, serviceId: a.serviceId, jobId: a.jobId, employerId: a.employerId, agencyId: a.agencyId, recruiterId: a.recruiterId, professionId: a.professionId, assignedTo: a.assignedTo, payer: a.payer }} /></Pop>}>
            <Progress stages={stages} now={a.stage} resume={a.resumeStage} t={t} />
            <div className="my-3"><Facts cols={3} rows={[[t("Employer"), a.employerId && <Link className="link" href={`/partners/employers/${a.employerId}`}>{pick(o.employers, a.employerId) ?? "—"}</Link>], [t("Service"), pick(o.services, a.serviceId)], [t("Who pays for the service"), t(L.PAYER[a.payer])], [t("Recruitment company"), pick(o.recruiters, a.recruiterId)], [t("Agency"), pick(o.agencies, a.agencyId)], [t("Responsible employee"), pick(o.staff, a.assignedTo)]]} /></div>
            {may && <div className="mb-4 rounded-md bg-sky p-3"><StageForm key={a.stage} id={a.id} now={a.stage} stages={o.stages} next={nx?.code ?? a.resumeStage ?? undefined} /></div>}
            <div className="grid gap-4 lg:grid-cols-3">
              <div><h3 className="mb-2">{t("Timeline")}</h3><History rows={history} stages={stages} t={t} l={l} /></div>
              <div><h3 className="mb-2 flex items-center justify-between">{t("Interviews")}{may && <Pop className="btn btn-sm" label={t("Add")} title={t("Interview")}><InterviewForm applicationId={a.id} /></Pop>}</h3>{interviews.map((i) => <div key={i.id} className="mb-2 rounded border border-line p-2"><Status t={t} code={i.status} map={L.INT_STATUS} /> {time(i.startsAt, l)}<div className="text-xs text-mute">{t(L.INT_MODE[i.mode])}{i.location && ` · ${i.location}`}{i.note && ` · ${i.note}`}</div>{may && <Pop className="btn btn-sm mt-1" label={t("Change")} title={t("Interview")}><InterviewForm applicationId={a.id} at={local(i.startsAt)} v={{ id: i.id, mode: i.mode, location: i.location, status: i.status, note: i.note }} /></Pop>}</div>)}</div>
              <div><h3 className="mb-2 flex items-center justify-between">{t("Contract, permit, embassy, visa, travel")}{may && <Pop className="btn btn-sm" label={t("Add")} title={t("Step")}><ProcedureForm applicationId={a.id} /></Pop>}</h3>{procedures.map((p) => <div key={p.id} className="mb-2 rounded border border-line p-2"><b>{t(L.PROC[p.kind])}</b> <Status t={t} code={p.status} map={L.PROC_STATUS} /><div className="text-xs text-mute">{[p.reference, p.happensOn && day(p.happensOn, l), p.expiresOn && `${t("Expiry date")}: ${day(p.expiresOn, l)}`, p.note].filter(Boolean).join(" · ")}</div>{may && <Pop className="btn btn-sm mt-1" label={t("Change")} title={t(L.PROC[p.kind])}><ProcedureForm applicationId={a.id} v={{ id: p.id, kind: p.kind, status: p.status, reference: p.reference, happensOn: p.happensOn, expiresOn: p.expiresOn, note: p.note }} /></Pop>}</div>)}</div>
            </div></Card>; })}
        </div>;
      })()}

      {tab === "money" && !acc.hidden && await (async () => {
        const inv = await db.select({ id: s.invoices.id, number: s.invoices.number, status: s.invoices.status, type: s.invoices.type, ob: s.invoiceLines.obligationId }).from(s.invoices).innerJoin(s.invoiceLines, eq(s.invoiceLines.invoiceId, s.invoices.id)).where(inArray(s.invoiceLines.obligationId, income.length ? income.map((x) => x.id) : ["00000000-0000-0000-0000-000000000000"]));
        const payers = confirm ? await paidBy(db, acc.obligations.filter((x) => Number(x.settled) > 0).map((x) => x.id)) : [], plan = (x: string) => acc.plans.filter((q) => q.obligation_id === x);
        const ref = (a: string | null) => acc.applications.find((x) => x.id === a);
        return <div className="space-y-4">
          <Card title={t("Financial summary")}><MoneySummary rows={acc.summary} t={t} /></Card>
          {acc.missing.length > 0 && <Note>{t("Price not set")}: {acc.missing.map((m) => `${m.ref} (${t(L.PLAN_PARTY[m.party])})`).join(", ")}. {can(c, "finance.price") ? <Link className="link" href="/finance/prices">{t("Open the price list")}</Link> : t("The manager must set it.")}</Note>}
          <Card title={t("What is owed")}>{acc.obligations.length ? <div className="scroll-x"><table className="tbl"><thead><tr><th>{t("For")}</th><th>{t("Party")}</th><th className="!text-end">{t("Total amount")}</th><th className="!text-end">{t("Paid")}</th><th className="!text-end">{t("Waiting")}</th><th className="!text-end">{t("Balance")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{acc.obligations.map((x) => { const a = ref(x.applicationId), iv = inv.filter((i) => i.ob === x.id && i.status !== "DISCARDED"); return <tr key={x.id} className={x.status === "CANCELLED" ? "opacity-60" : ""}><td><div className="font-medium">{x.description}</div><div className="text-xs text-mute">{x.ref}{a && <> · {a.ref} {countryName(a.destination, l)}</>}{x.overrideReason && <> · {t("Special price")}: {x.overrideReason}</>}{!x.recognisedOn && x.status === "ACTIVE" && <> · {t("Not due yet")}</>}</div>{x.status === "ACTIVE" && <AdvanceLine due={x.advanceDue} settled={x.settled} c={x.currency} t={t} out={x.direction === "OUT"} />}<Plan list={plan(x.id)} t={t} l={l} now={today()} /></td><td>{t(x.direction === "IN" ? "Owed to us" : "Owed by us")}<div className="text-xs text-mute">{t(L.PARTY[x.partyType])}</div></td><td className="text-end">{x.mode === "FREE" ? t("No charge") : <Money v={x.amount} c={x.currency} />}</td><td className="text-end"><Money v={x.settled} c={x.currency} /></td><td className="text-end">{Number(x.pending) ? <Money v={x.pending} c={x.currency} /> : "—"}</td><td className="text-end"><Money v={x.balance} c={x.currency} strong /></td><td><Pay t={t} code={x.pay_status} /></td>
            <td><div className="flex flex-wrap justify-end gap-1">{iv.map((i) => <Link key={i.id} className="btn btn-sm" href={`/finance/invoices/${i.id}`}>{i.number ?? t("Draft")}</Link>)}
              {x.direction === "IN" && x.status === "ACTIVE" && x.mode === "PAID" && can(c, "finance.invoice") && !iv.some((i) => i.type === "INVOICE" && i.status !== "CANCELLED") && <Act action={draftInvoiceAction} data={{ obligationIds: x.id }}>{t("Invoice")}</Act>}
              {x.direction === "IN" && x.status === "ACTIVE" && x.mode === "PAID" && can(c, "finance.invoice") && Number(x.balance) > 0 && !iv.some((i) => i.type === "INVOICE" && i.status !== "CANCELLED") && <Pop className="btn btn-sm" label={t("Advance invoice")} title={`${t("Advance invoice")} · ${x.ref}`}><AdvanceInvoiceForm id={x.id} currency={x.currency} amount={Number(x.advanceDue) > 0 ? x.advanceDue : x.balance} /></Pop>}
              {Number(x.settled) > 0 && confirm && <Pop className="btn btn-sm" label={t("Refund")} title={t("Refund")}><RefundForm obligationId={x.id} currency={x.currency} max={x.settled} accounts={o.accounts} day={today()} payers={payers.filter((q) => q.obligation_id === x.id).map((q) => ({ v: `${q.party_type}:${q.party_id}`, l: `${q.party} (${q.net})` }))} /></Pop>}
              {x.status === "ACTIVE" && Number(x.amount) > 0 && can(c, "finance.adjust") && (x.direction === "IN" || costs) && <Pop wide className="btn btn-sm" label={t("Installments")} title={`${t("Installments")} · ${x.ref}`}><PlanForm id={x.id} currency={x.currency} total={x.amount} advance={Number(x.settled) > Number(x.advanceDue) ? x.settled : x.advanceDue} plan={plan(x.id).map((q) => ({ dueOn: q.due_on, amount: q.amount }))} day={today()} /></Pop>}
              {x.status === "ACTIVE" && x.mode === "PAID" && can(c, "finance.adjust") && can(c, "finance.price") && <><Pop className="btn btn-sm" label={t("Correct")} title={t("Correct the agreed amount")}><AdjustForm id={x.id} currency={x.currency} amount={x.amount} /></Pop><Act action={cancelObligationAction} data={{ id: x.id }} reason={t("Cancel this amount")}>{t("Cancel")}</Act></>}</div></td></tr>; })}</tbody></table></div> : <Empty>{t("No amounts yet. Create an application first.")}</Empty>}</Card>
          <Card title={t("Payment history")} right={payPop && <span className="flex flex-wrap gap-2">{payPop}</span>}>{acc.credit.length > 0 && <div className="mb-3"><Note tone="blue">{t("Advance, not used yet")}: {acc.credit.map((x) => <span key={x.id} className="me-3">{seePay ? <Link className="link" href={`/finance/payments/${x.id}`}>{x.receipt_no ?? x.number}</Link> : x.receipt_no} <Money v={x.unallocated} c={x.currency} /> {x.party_type !== "CANDIDATE" && <>({t(x.direction === "IN" ? "Received from" : "Paid to")} {x.party})</>}</span>)}</Note></div>}{acc.payments.length ? <div className="scroll-x"><table className="tbl"><thead><tr><th>{t("Date")}</th><th>{t("Number")}</th><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Method")}</th><th>{t("Recorded by")}</th><th className="!text-end">{t("Amount")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{acc.payments.map((p) => <tr key={p.id}><td>{day(p.paid_on, l)}</td><td>{seePay ? <Link className="link num" href={`/finance/payments/${p.id}`}>{p.receipt_no ?? p.number}</Link> : <span className="num">{p.receipt_no ?? p.number}</span>}</td><td>{p.party}<div className="text-xs text-mute">{t(p.kind === "REFUND" ? "Refund" : p.direction === "IN" ? "Received" : "Paid")}</div></td><td>{p.kind === "REFUND" ? t("Refund") : p.is_advance ? <span className="font-medium text-navy">{t("Advance")}</span> : t("Further payment")}</td><td>{t(L.METHOD[p.method])}{p.bank_ref && <div className="text-xs text-mute">{t("Reference")}: {p.bank_ref}</div>}</td><td>{p.entered ?? "—"}{p.note && <div dir="auto" className="text-xs text-mute">{p.note}</div>}</td><td className="text-end"><Money v={p.part} c={p.currency} /></td><td><Status t={t} code={p.status} map={L.MONEY_STATUS} /></td><td>{p.status === "CONFIRMED" && seePay && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`/api/pdf/receipt/${p.id}`}>{t(p.direction === "IN" ? "Receipt" : "Voucher")}</a>}</td></tr>)}</tbody></table></div> : <p className="text-mute">{t("No payments yet.")}</p>}</Card>
        </div>;
      })()}

      {tab === "messages" && await (async () => {
        const msgs = await contactsOf({ candidateId: id });
        return <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4"><Card title={t("Write down a contact")}><ActionForm action={contactAction} className="space-y-3"><input type="hidden" name="candidateId" value={id} /><div className="grid gap-3 sm:grid-cols-2"><F name="channel" label={t("Type")} value="NOTE" required options={mapOptions(t, L.CHANNEL)} /><F name="direction" label={t("Direction")} value="OUT" required options={[{ v: "OUT", l: t("We contacted them") }, { v: "IN", l: t("They contacted us") }]} /></div><F name="subject" label={t("Subject")} /><F name="body" label={t("Text")} rows={4} required />{can(c, "comms.send") && k.email && <Check name="send" label={t("Really send it as an e-mail to {to}", { to: k.email })} />}<Save /></ActionForm></Card>
            <Card title={t("Tasks")}><ActionForm action={taskAction} className="mb-3 grid gap-3 sm:grid-cols-2"><input type="hidden" name="candidateId" value={id} /><F name="title" label={t("What must be done")} required wide /><F name="dueAt" type="datetime-local" label={t("When")} /><F name="assignedTo" label={t("Who")} options={o.staff} empty={t("Me")} /><div className="col-span-full"><Save>{t("Add the task")}</Save></div></ActionForm><ul className="divide-y divide-line">{tasks.map((x) => <li key={x.t.id} className="py-2">{x.t.title}<div className="text-xs text-mute">{time(x.t.dueAt, l)} · {x.staff}</div></li>)}</ul></Card></div>
          <Card title={t("Contact history")}>{msgs.length ? <ul className="divide-y divide-line">{msgs.map(({ m, by }) => <li key={m.id} className="py-2"><div className="flex flex-wrap items-center gap-2"><b>{t(L.CHANNEL[m.channel])}</b>{m.channel !== "NOTE" && <span className="text-xs text-mute">{t(m.direction === "IN" ? "They contacted us" : "We contacted them")}</span>}<Status t={t} code={m.status} map={L.MAIL_STATUS} /><span className="ms-auto text-xs text-mute">{time(m.createdAt, l)} · {by ?? "—"}</span></div>{m.subject && <div dir="auto" className="font-medium">{m.subject}</div>}<p dir="auto" className="whitespace-pre-wrap">{m.body}</p>{m.error && <p className="text-xs text-amber-900">{t(m.error)}</p>}</li>)}</ul> : <p className="text-mute">{t("No contacts yet.")}</p>}</Card>
        </div>;
      })()}

      {tab === "history" && await (async () => {
        const ids = [id, ...acc.applications.map((a) => a.id), ...docs.map((d) => d.id)], money = can(c, "finance.view") ? [...acc.obligations.map((x) => x.id), ...acc.payments.map((p) => p.id)] : [];
        const log = await db.select().from(s.auditLogs).where(and(or(inArray(s.auditLogs.entityId, [...ids, ...money])))).orderBy(desc(s.auditLogs.id)).limit(200);
        return <Card title={t("Everything that happened to this file")}><ul className="divide-y divide-line">{log.map((x) => <li key={x.id} className="grid gap-1 py-2 sm:grid-cols-[11rem_10rem_1fr]"><span className="text-mute">{time(x.at, l)}</span><span>{x.actorLabel}</span><span><b className="text-xs">{x.action.replace(/_/g, " ").toLowerCase()}</b> <span dir="auto">{x.summary}</span></span></li>)}</ul></Card>;
      })()}
    </>
  );
}
