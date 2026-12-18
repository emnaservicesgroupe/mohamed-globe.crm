import { and, desc, eq, inArray, or } from "drizzle-orm";
import Link from "next/link";
import { assignAction, candidateStatusAction, closePaymentAction, confirmPaymentAction, reverseAdditionalAction, cancelObligationAction, contactAction, draftInvoiceAction, removeDocAction, reviewDocAction, taskAction } from "@/app/actions";
import { load, staffPage } from "@/app/staff";
import { db, s } from "@/db";
import * as L from "@/lib/labels";
import type { Extraction } from "@/server/ai";
import { can, today } from "@/server/core";
import { listTasks } from "@/server/business";
import { ASKABLE_DOCS, candidateDocuments, DOC_CATEGORIES, PROCEDURE_DOCS, VIDEO_CATEGORIES, type DocCategory } from "@/server/files";
import { lastRequest } from "@/server/requests";
import { AskForm } from "@/ui/ask";
import { iformItems, iformMissing, iformSheet } from "@/server/iform";
import { IFormEditor } from "@/ui/iform";
import { VisaForm } from "@/ui/visa";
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
import { AdditionalAmountForm, AdjustForm, AdvanceInvoiceForm, CorrectPaymentForm, InvoiceMaker, PaymentForm, PlanForm, RefundForm } from "@/ui/money";
import { fmt, trim } from "@/lib/money";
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
  const others = income.filter((x) => x.partyType !== "CANDIDATE" && x.status === "ACTIVE" && Number(x.balance) > 0 && (x.partyType !== "EMPLOYER" || can(c, "finance.view")));
  const owedBy = (x: { partyType: string; partyId: string | null }) => `${t(L.PARTY[x.partyType] ?? L.PLAN_PARTY[x.partyType.toLowerCase() as keyof typeof L.PLAN_PARTY] ?? x.partyType)}${x.partyType === "AGENCY" ? `: ${pick(o.agencies, x.partyId) ?? ""}` : x.partyType === "EMPLOYER" ? `: ${pick(o.employers, x.partyId) ?? ""}` : ""}`;
  const waiting = acc.payments.filter((p) => p.status === "PENDING");
  const notOwed = !due.length && others.length > 0 && <div className="mb-3"><Note>{t("The candidate owes nothing now.")} {t("Still owed for this candidate")}: {others.map((x) => <span key={x.id} className="me-2 inline-block"><b>{owedBy(x)}</b> <Money v={x.balance} c={x.currency} /></span>)}. {t("Money from the agency or the employer: use “Advance from a company”.")}</Note></div>;
  const payPop = canPay && k.status !== "ARCHIVED" && <>{(due.length ? due : [{ currency: undefined, balance: "0" }]).map((x) => <Pop key={x.currency ?? "x"} className="btn btn-gold" label={`+ ${t("Add payment / installment")}` + (due.length > 1 ? ` (${x.currency})` : "")} title={`${t("Payment from")} ${name}`}>{notOwed}<PaymentForm party="CANDIDATE" partyId={id} accounts={o.accounts} currency={x.currency} amount={x.currency && trim(x.balance)} day={today()} staff={o.staff} confirm={confirm} onlyListed={false} advanceBox /></Pop>)}{can(c, "partners.view") && <Pop wide className="btn" label={t("Advance from a company")} title={`${t("A company pays for")} ${name}`}><PaymentForm parties={{ AGENCY: o.agencies, EMPLOYER: o.employers, SUPPLIER: o.recruiters }} forCandidate={id} accounts={o.accounts} day={today()} staff={o.staff} confirm={confirm} /></Pop>}</>;
  // A new amount agreed later: only people who set prices may add it, and only to an open amount the candidate owes.
  const agreements = mine.filter((x) => x.mode === "PAID").map((x) => ({ v: x.id, l: `${x.ref} · ${x.description} · ${fmt(x.amount, x.currency)}`, currency: x.currency }));
  const addPop = can(c, "finance.adjust") && can(c, "finance.price") && k.status !== "ARCHIVED" && agreements.length > 0 && <Pop className="btn" label={`+ ${t("Add additional amount")}`} title={`${t("Additional amount")} · ${name}`}><AdditionalAmountForm agreements={agreements} day={today()} /></Pop>;
  const payName = (p: { kind: string; is_advance: boolean; pay_type: string | null }) => (p.kind === "REFUND" ? "Refund" : L.PAY_TYPE_OPTS.find((x) => x.v === p.pay_type)?.l ?? (p.is_advance ? "Advance" : "Further payment"));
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
    ...(canPay ? others.map((x) => ({ text: <>{owedBy(x)}: <Money v={x.balance} c={x.currency} /></>, href: `${base}?tab=money` })) : []),
    ...(waiting.length && seePay ? [{ text: t("{n} payments wait for confirmation", { n: waiting.length }), href: `${base}?tab=money`, tone: "amber" as const }] : []),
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
  const tabs = [["overview", t("Overview")], ["documents", t("Documents"), docs.length], ["videos", t("Videos"), docs.filter((d) => d.mime.startsWith("video/")).length], ["visa", t("Visa")], ["iform", t("I-Form")], ["applications", t("Applications"), acc.applications.length], ...(acc.hidden ? [] : [["money", t("Finance")]]), ["messages", t("Messages and tasks"), tasks.length], ["history", t("History")]] as [string, string, number?][];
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
                {income.filter((x) => x.partyType === "AGENCY" && x.status === "ACTIVE").map((x) => <tr key={x.id}><td className="text-mute">{owedBy(x)}<div className="text-xs">{t("Balance")}: <Money v={x.balance} c={x.currency} /></div></td><td className="text-end"><Money v={x.amount} c={x.currency} /></td></tr>)}
              {waiting.map((p) => <tr key={`w${p.id}`}><td className="text-amber-900">{t("Waiting for confirmation")} · {p.number}</td><td className="text-end text-amber-900"><Money v={p.part} c={p.currency} /></td></tr>)}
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

      {tab === "videos" && (() => {
        const videos = docs.filter((d) => d.mime.startsWith("video/"));
        return <Card title={t("Videos")} right={<span className="text-xs text-mute">{t("Employers only see accepted videos.")}</span>}>
          <div data-testid="videos">
            {upload && <div className="mb-4 flex flex-wrap gap-4 rounded-md bg-sky p-3">{VIDEO_CATEGORIES.map((cat) => <Upload key={cat} data={{ ownerType: "CANDIDATE", ownerId: id, category: cat }} accept=".mp4,.mov,.webm" label={`${t("Add")}: ${t(DOC_CATEGORIES[cat].label)}`} />)}<p className="hint w-full">{t("MP4, MOV or WebM up to 300 MB.")}</p></div>}
            {videos.length ? <div className="grid gap-4 md:grid-cols-2">{videos.map((d) => <div key={d.id} className="space-y-2 rounded-md border border-line p-3">
              {seeDoc(d) ? <video controls preload="metadata" className="aspect-video w-full rounded-lg bg-black" src={`/api/files/${d.id}`} aria-label={t((DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER).label)} /> : <div className="flex aspect-video items-center justify-center rounded-lg bg-gray-50 text-mute">{t("Private document")}</div>}
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="font-medium">{t((DOC_CATEGORIES[d.category as DocCategory] ?? DOC_CATEGORIES.OTHER).label)}</div><div className="truncate text-xs text-mute" dir="auto">{d.fileName} · {(d.size / 1048576).toFixed(1)} MB · {time(d.createdAt, l)}</div></div><Status t={t} code={d.status} map={L.DOC_STATUS} /></div>
              {d.reviewNote && <p className="text-xs text-red-700">{d.reviewNote}</p>}
              {seeDoc(d) && <div className="flex flex-wrap gap-2"><a className="btn btn-sm" href={`/api/files/${d.id}?download`}>{t("Download")}</a>{review && <>{d.status !== "APPROVED" && <Act action={reviewDocAction} data={{ id: d.id, to: "APPROVED" }}>{t("Approve")}</Act>}{d.status === "PENDING" && <Act action={reviewDocAction} data={{ id: d.id, to: "REJECTED" }} reason={t("Reject this file")}>{t("Reject")}</Act>}<Act action={removeDocAction} data={{ id: d.id }} reason={t("Remove this file")} className="btn btn-sm btn-red">{t("Remove")}</Act></>}</div>}
            </div>)}</div> : <Empty>{t("No video yet")}</Empty>}
          </div>
        </Card>;
      })()}
      {tab === "visa" && await (async () => {
        const ids = acc.applications.map((a) => a.id), procs = ids.length ? await db.select().from(s.procedures).where(and(inArray(s.procedures.applicationId, ids), eq(s.procedures.kind, "VISA"))).orderBy(desc(s.procedures.createdAt)) : [];
        const open = acc.applications.filter((a) => !["REJECTED", "CANCELLED", "COMPLETED"].includes(a.stage)), mayVisa = upload && can(c, "applications.edit");
        const visaDocs = docs.filter((d) => d.category === "VISA"), loose = visaDocs.filter((d) => !d.applicationId || !ids.includes(d.applicationId));
        const fileLine = (d: (typeof docs)[number]) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2"><span className="min-w-0"><span className="block truncate text-sm" dir="auto">{d.fileName}</span><span className="text-xs text-mute">{d.uploadedLabel} · {time(d.createdAt, l)}</span></span><span className="flex flex-wrap items-center gap-2"><Status t={t} code={d.status} map={L.DOC_STATUS} />{seeDoc(d) ? <><a className="btn btn-sm" href={`/api/files/${d.id}`} target="_blank" rel="noreferrer">{t("Open")}</a><a className="btn btn-sm" href={`/api/files/${d.id}?download`}>{t("Download")}</a></> : <span className="text-xs text-mute">{t("Private document")}</span>}{review && d.status === "PENDING" && seeDoc(d) && <Act action={reviewDocAction} data={{ id: d.id, to: "APPROVED" }}>{t("Approve")}</Act>}</span></li>;
        const left = (to: string | null) => { if (!to) return null; const n = Math.round((Date.parse(to) - Date.parse(today())) / 864e5); return n < 0 ? <Badge tone="red">{t("Expired")}</Badge> : n <= 60 ? <Badge tone="amber">{t("{n} days left", { n })}</Badge> : <Badge tone="green">{t("{n} days left", { n })}</Badge>; };
        return <div className="grid gap-4 lg:grid-cols-3" data-testid="visa">
          <div className="space-y-4 lg:col-span-2">
            {!acc.applications.length ? <Card title={t("Visa")}><Empty action={move ? <Link className="btn btn-main" href={`${base}?tab=applications`}>{t("New application")}</Link> : undefined}>{t("Create an application first: the visa belongs to an application.")}</Empty></Card>
              : mayVisa && open.length ? <Card title={t("Record the visa")}><p className="mb-3 text-sm text-mute">{t("When the visa is ready, upload it here with its dates. Saving keeps the file, marks the visa step as approved and moves the application to “Visa Approved”.")}</p><VisaForm apps={open.map((a) => ({ v: a.id, l: `${a.ref} · ${countryName(a.destination, l)}` }))} today={today()} /></Card> : null}
            {acc.applications.map((a) => { const p = procs.find((x) => x.applicationId === a.id), mine = visaDocs.filter((d) => d.applicationId === a.id); return <Card key={a.id} title={<span className="inline-flex flex-wrap items-center gap-2">{t("Visa")} · <Country code={a.destination} l={l} /><span className="num text-xs font-normal text-mute">{a.ref}</span></span>} right={<Badge tone={stageTone(a.stage)}>{t(stages.find((x) => x.code === a.stage)?.name ?? a.stage)}</Badge>}>
              {p ? <dl className="mb-3 grid gap-3 text-sm sm:grid-cols-4"><div><dt className="text-xs text-mute">{t("Status")}</dt><dd><Status t={t} code={p.status} map={L.PROC_STATUS} /></dd></div><div><dt className="text-xs text-mute">{t("Visa number")}</dt><dd className="num font-medium">{p.reference ?? "—"}</dd></div><div><dt className="text-xs text-mute">{t("Date of issue")}</dt><dd>{day(p.happensOn, l)}</dd></div><div><dt className="text-xs text-mute">{t("Expiry date")}</dt><dd className="flex flex-wrap items-center gap-2">{day(p.expiresOn, l)} {left(p.expiresOn)}</dd></div></dl> : <p className="mb-3 text-sm text-mute">{t("No visa recorded yet.")}</p>}
              {mine.length ? <ul className="space-y-2">{mine.map(fileLine)}</ul> : null}
            </Card>; })}
            {loose.length > 0 && <Card title={t("Visa files without an application")}><ul className="space-y-2">{loose.map(fileLine)}</ul></Card>}
          </div>
          <div className="space-y-4">
            <Card title={t("Papers for the visa")}><ul className="space-y-2">{(["WORK_PERMIT", "EMBASSY", "VISA_APPLICATION", "TRAVEL_TICKET"] as DocCategory[]).map((x) => docRow(x))}</ul></Card>
            <Card title={t("Previous visas")}><ul className="space-y-2">{docRow("OLD_VISA")}</ul><p className="hint mt-2"><Link className="underline" href={`${base}?tab=iform`}>{t("Visas of the past three years")}: {t("I-Form")}</Link></p></Card>
          </div>
        </div>;
      })()}
      {tab === "iform" && await (async () => {
        const sh = await iformSheet(c, id), items = iformItems(sh), gaps = iformMissing(items), total = items.reduce((n, i) => n + i.rows.length, 0), f = sh.f;
        const fromProfile = new Set(["1", "5", "6", "7", "8", "9", "12"]);
        return <div className="grid gap-4 lg:grid-cols-3" data-testid="iform">
          <Card title={t("I-Form answers")} className="lg:col-span-2">
            <p className="mb-4 text-sm text-mute">{t("Name, parents, phone, e-mail, address and children come from the profile. Documents and the photo come from the Documents tab. Fill in here only what the profile does not hold.")}</p>
            {edit ? <IFormEditor candidateId={id} married={k.maritalStatus === "MARRIED"} countries={o.countries} v={f && { previousStays: f.previousStays, albaniaEntries: f.albaniaEntries, hadVisas: f.hadVisas, visaRefused: f.visaRefused, refusalNote: f.refusalNote, visas: f.visas, childrenInCare: f.childrenInCare, underageChildren: f.underageChildren, kids: f.kids, spouseFirstName: f.spouseFirstName, spouseLastName: f.spouseLastName, spouseBirthDate: f.spouseBirthDate, spouseBirthPlace: f.spouseBirthPlace, version: f.version }} /> : <Note tone="grey">{t("You may read this form but not change it.")}</Note>}
          </Card>
          <div className="space-y-4">
            <Card title={t("Download the form")}>
              <div className="mb-3"><Meter label={`${t("Form complete")}: ${total - gaps.length} / ${total}`} pct={Math.round(((total - gaps.length) / total) * 100)} tone={gaps.length ? "bg-gold" : "bg-green-600"} /></div>
              <div className="mb-3 flex items-center gap-3"><Photo doc={sh.photo?.id ?? null} name={name} size={72} /><span className="text-xs text-mute">{sh.photo ? t(sh.photo.category === "PASSPORT_PHOTO" ? "The passport-size photo is printed on the form." : "The candidate photo is printed on the form. Upload a passport-size photo (47 × 36 mm) for the embassy.") : t("No photo yet. Upload a passport-size photo (47 × 36 mm).")}</span></div>
              {priv ? <div className="flex flex-wrap gap-2"><a className="btn btn-main" href={`/api/pdf/iform/${id}?download`}>{t("Download the I-Form (PDF)")}</a><a className="btn" href={`/api/pdf/iform/${id}`} target="_blank" rel="noreferrer">{t("Open")}</a></div> : <Note tone="grey">{t("Only staff who may open private documents can download this form.")}</Note>}
              <p className="hint mt-2">{t("The form is in English, like the original. Empty items stay empty lines so they can be written by hand. Every download is written in the history.")}</p>
            </Card>
            <Card title={t("Still missing")}>
              {gaps.length ? <ul className="space-y-1.5 text-sm">{gaps.map((g) => <li key={`${g.no}-${g.q}`} className="flex flex-wrap items-baseline justify-between gap-2"><span>{g.no && <b className="text-gold">{g.no}. </b>}{t(g.q)}</span>{g.file ? (upload && <Link className="text-xs underline" href={`${base}?tab=documents`}>{t("Upload")}</Link>) : fromProfile.has(g.no) ? (edit && <Link className="text-xs underline" href={`${base}/edit`}>{t("Edit profile")}</Link>) : <span className="text-xs text-mute">{t("Fill in on the left")}</span>}</li>)}</ul> : <Note tone="green">{t("All items of this form are complete.")}</Note>}
            </Card>
          </div>
        </div>;
      })()}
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
        const inv = await db.select({ id: s.invoices.id, number: s.invoices.number, status: s.invoices.status, type: s.invoices.type, ob: s.invoiceLines.obligationId, amount: s.invoiceLines.amount }).from(s.invoices).innerJoin(s.invoiceLines, eq(s.invoiceLines.invoiceId, s.invoices.id)).where(inArray(s.invoiceLines.obligationId, income.length ? income.map((x) => x.id) : ["00000000-0000-0000-0000-000000000000"]));
        const payers = confirm ? await paidBy(db, acc.obligations.filter((x) => Number(x.settled) > 0).map((x) => x.id)) : [], plan = (x: string) => acc.plans.filter((q) => q.obligation_id === x);
        const ref = (a: string | null) => acc.applications.find((x) => x.id === a);
        const invoiced = (ob: string) => inv.filter((i) => i.ob === ob).reduce((n, i) => n + (i.type === "INVOICE" && (i.status === "DRAFT" || i.status === "ISSUED") ? Number(i.amount) : i.type === "CREDIT_NOTE" && i.status === "ISSUED" ? -Number(i.amount) : 0), 0);
        // Every money event of the candidate, oldest first: agreements, additional amounts, corrections and payments.
        const own = acc.obligations.filter((x) => x.partyType === "CANDIDATE" && x.direction === "IN");
        const when = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));
        type Ev = { key: string; sort: string; on: string; kind: string; ref: string; href?: string; text: string; by: string | null; owed?: string; paid?: string; currency: string; status?: string; back?: string; pay?: (typeof acc.payments)[number] };
        const events: Ev[] = [
          ...own.map((x) => ({ key: `o${x.id}`, sort: `${when(x.createdAt).slice(0, 10)} ${when(x.createdAt)}`, on: when(x.createdAt).slice(0, 10), kind: "Original amount", ref: x.ref, text: x.description + (x.status === "CANCELLED" ? ` · ${t("Cancelled")}` : ""), by: null, owed: x.agreedAmount, currency: x.currency })),
          ...acc.changes.map((j) => ({ key: `j${j.id}`, sort: `${j.effective_on} ${when(j.created_at)}`, on: j.effective_on, kind: j.kind === "ADDITIONAL" ? (j.reverses ? "Additional amount taken back" : "Additional amount") : "Correction", ref: j.ref, text: j.reason + (j.reversed ? ` · ${t("Taken back")}` : ""), by: j.by, owed: j.delta, currency: j.currency, back: j.kind === "ADDITIONAL" && !j.reverses && !j.reversed && Number(j.delta) > 0 ? j.id : undefined })),
          ...acc.payments.filter((p) => p.direction === "IN").map((p) => ({ key: `p${p.id}`, sort: `${p.paid_on} ${when(p.created_at)}`, on: p.paid_on, kind: payName(p), ref: p.receipt_no ?? p.number, href: seePay ? `/finance/payments/${p.id}` : undefined, text: [p.party, p.bank_ref, p.note].filter(Boolean).join(" · "), by: p.entered, paid: p.kind === "REFUND" ? `-${p.part}` : p.part, currency: p.currency, status: p.status , pay: p})),
        ].sort((a, b) => a.sort.localeCompare(b.sort));
        const takeBack = can(c, "finance.adjust") && can(c, "finance.price"), setPrice = takeBack, plans = can(c, "finance.adjust");
        // ---- the Finance tab, laid out like the owner's other CRM: both sides, the schedule, invoices, then every payment ----
        const out = acc.obligations.filter((x) => x.direction === "OUT"), cur = (list: typeof acc.obligations) => [...new Set(list.map((x) => x.currency))].sort();
        const sumOf = (list: typeof acc.obligations, k: "amount" | "settled" | "balance", cy: string) => list.filter((x) => x.currency === cy && x.status === "ACTIVE").reduce((n, x) => n + Number(x[k]), 0).toFixed(3);
        const otherIn = income.filter((x) => x.partyType !== "CANDIDATE" && x.status === "ACTIVE");
        const payersIn = [...new Set(income.filter((x) => x.status === "ACTIVE").map((x) => owedBy(x)))];
        const costMissing = acc.missing.some((m) => m.party !== "candidate" && m.party !== "agency");
        const st = (x: (typeof acc.obligations)[number]) => (x.mode === "FREE" ? "FREE" : x.pay_status);
        const steps = (x: (typeof acc.obligations)[number]) => {
          const list = plan(x.id);
          if (!list.length) return [{ key: x.id, name: x.description, amount: x.mode === "FREE" ? null : x.amount, when: x.recognisedOn ? day(x.recognisedOn, l) : t("When this step is reached"), covered: x.settled, left: x.balance, status: st(x) }];
          return list.map((q) => ({ key: q.id, name: `${x.description} · ${t("Installment")} ${q.no}/${q.count}`, amount: q.amount, when: day(q.due_on, l), covered: q.paid, left: q.remaining, status: Number(q.remaining) <= 0 ? "PAID" : q.due_on < today() ? "OVERDUE" : Number(q.paid) > 0 ? "PARTIAL" : "SCHEDULED" }));
        };
        const rowsFor = acc.obligations.filter((x) => x.direction === "IN" || costs);
        const openSteps = income.filter((x) => x.status === "ACTIVE" && x.mode === "PAID" && Number(x.amount) - invoiced(x.id) > 0.0005).map((x) => ({ v: x.id, l: `${x.description} · ${owedBy(x)}`, currency: x.currency, open: (Number(x.amount) - invoiced(x.id)).toFixed(3) }));
        const invList = [...new Map(inv.filter((i) => i.status !== "DISCARDED").map((i) => [i.id, i])).values()];
        const STEP: Record<string, string> = { PAID: "Paid in full", PARTIAL: "Partially paid", SCHEDULED: "Scheduled", OVERDUE: "Overdue", UNPAID: "Unpaid", FREE: "No charge", OVERPAID: "Overpaid" };
        const tone = (s: string) => ({ PAID: "bg-green-50 text-green-800", PARTIAL: "bg-amber-50 text-amber-900", OVERDUE: "bg-red-50 text-red-800", UNPAID: "bg-sky text-navy", SCHEDULED: "bg-sky text-navy", OVERPAID: "bg-sky text-navy" } as Record<string, string>)[s] ?? "bg-gray-100 text-gray-700";
        const chip = (s: string) => <span data-step={s} className={`rounded px-2 py-0.5 text-xs font-medium ${tone(s)}`}>{t(STEP[s] ?? s)}</span>;
        const payActions = (p: (typeof acc.payments)[number]) => <span className="flex flex-wrap justify-end gap-1">
          {seePay && <Link className="btn btn-sm" href={`/finance/payments/${p.id}`}>{t("View")}</Link>}
          {p.status === "PENDING" && confirm && <Act action={confirmPaymentAction} data={{ id: p.id }} className="btn btn-sm btn-main">{t("Confirm")}</Act>}
          {p.status === "CONFIRMED" && seePay && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`/api/pdf/receipt/${p.id}`}>{t(p.direction === "IN" ? "Receipt" : "Voucher")}</a>}
          {confirm && p.kind === "PAYMENT" && ["PENDING", "CONFIRMED"].includes(p.status) && <Pop wide className="btn btn-sm" label={t("Edit")} title={`${t("Correct")} ${p.receipt_no ?? p.number}`}><CorrectPaymentForm stay id={p.id} currency={p.currency} amount={p.amount} day={p.paid_on} today={today()} method={p.method} bankRef={p.bank_ref} payType={p.pay_type} accounts={o.accounts} /></Pop>}
          {confirm && p.kind === "PAYMENT" && ["PENDING", "CONFIRMED"].includes(p.status) && <Act action={closePaymentAction} data={{ id: p.id, to: p.status === "CONFIRMED" ? "REVERSED" : "REJECTED" }} className="btn btn-sm btn-red" reason={t("Why is this payment voided? It stays in the history.")}>{t("Void")}</Act>}</span>;
        const fig = (k: string, v: React.ReactNode) => <div><div className="text-mute">{t(k)}</div><div className="num font-semibold">{v}</div></div>;
        return <div className="space-y-4">
          <Card title={t("Finance")}>
            <p className="mb-3 text-mute">{t("Prices were copied from the price list when the file was opened. Later changes to the price list do not change this candidate.")}</p>
            <div className="mb-4 flex flex-wrap gap-2">{can(c, "finance.invoice") && openSteps.length > 0 && <a className="btn btn-gold" href="#invoices">{t("Generate invoice")}</a>}{payPop}{addPop}</div>
            {acc.missing.length > 0 && <div className="mb-3"><Note>{t("Price not set")}: {acc.missing.map((m) => `${m.ref} (${t(L.PLAN_PARTY[m.party])})`).join(", ")}. {can(c, "finance.price") ? <Link className="link" href="/finance/prices">{t("Open the price list")}</Link> : t("Price not set – needs manager")}</Note></div>}
            <div className={`grid gap-4 ${costs ? "lg:grid-cols-2" : ""}`}>
              <section className="rounded-lg border border-line p-4" data-testid="customer-side">
                <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-semibold">{t("Customer side (we receive)")}</h3>{acc.summary[0] && chip(acc.summary[0].balance && Number(acc.summary[0].balance) <= 0 ? "PAID" : Number(acc.summary[0].paid) > 0 ? "PARTIAL" : "SCHEDULED")}</div>
                <MoneySummary one rows={acc.summary} t={t} />
                {otherIn.length > 0 && <div className="mt-3 space-y-1 border-t border-line pt-2">{otherIn.map((x) => <div key={x.id} className="flex justify-between gap-3"><span>{owedBy(x)} · {x.description}</span><span><Money v={x.settled} c={x.currency} /> / <Money v={x.amount} c={x.currency} /> · {t("Outstanding")} <Money v={x.balance} c={x.currency} strong /></span></div>)}</div>}
              </section>
              {costs && <section className="rounded-lg border border-line p-4" data-testid="employer-side">
                <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-semibold">{t("Employer side (we pay)")}</h3>{out.length ? chip(out.every((x) => Number(x.balance) <= 0) ? "PAID" : out.some((x) => Number(x.settled) > 0) ? "PARTIAL" : "SCHEDULED") : <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{t("Price not set")}</span>}</div>
                {out.length ? cur(out).map((cy) => <div key={cy} className="space-y-1" data-currency={cy}>
                  <div className="flex justify-between"><span>{t("Price")}</span><Money v={sumOf(out, "amount", cy)} c={cy} /></div>
                  <div className="flex justify-between"><span>{t("Paid")}</span><Money v={sumOf(out, "settled", cy)} c={cy} /></div>
                  <div className="flex justify-between border-t border-line pt-1 font-semibold"><span>{t("Outstanding")}</span><Money v={sumOf(out, "balance", cy)} c={cy} /></div></div>)
                  : <div className="space-y-1"><div className="flex justify-between"><span>{t("Price")}</span><b>{t("Price not set")}</b></div><div className="flex justify-between"><span>{t("Paid")}</span><span>0.00</span></div><div className="flex justify-between"><span>{t("Outstanding")}</span><span>—</span></div></div>}
                {out.length > 0 && <ul className="mt-2 text-xs text-mute">{out.map((x) => <li key={x.id}>{owedBy(x)} · {x.description}</li>)}</ul>}
              </section>}
            </div>
            {costs && <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="profit">
              {fig("Contracted revenue", cur(income).map((cy) => <div key={cy}><Money v={sumOf(income, "amount", cy)} c={cy} /></div>))}
              {fig("Total cost", out.length ? cur(out).map((cy) => <div key={cy}><Money v={sumOf(out, "amount", cy)} c={cy} /></div>) : "—")}
              {fig("Expected gross profit", !out.length || costMissing ? <span className="text-xs font-normal text-mute">{t("Employer price not set – profit unknown")}</span> : acc.profit.map((p) => <div key={p.currency}><Money v={p.expected} c={p.currency} /></div>))}
              {fig("Net cash", acc.profit.some((p) => Number(p.cash) !== 0) ? acc.profit.map((p) => <div key={p.currency}><Money v={p.cash} c={p.currency} /></div>) : "—")}
            </div>}
            <p className="mt-3 text-xs text-mute">{t("Source")}: {agy ? agy.name : t("Direct")} · {t("Payer")}: {payersIn.join(", ") || "—"}</p>
          </Card>

          {setPrice && income.some((x) => x.status === "ACTIVE" && x.mode === "PAID") && <div><Pop wide className="btn" label={t("Change prices")} title={t("Change prices")}><div className="space-y-4">{acc.obligations.filter((x) => x.status === "ACTIVE" && x.mode === "PAID" && (x.direction === "IN" || costs)).map((x) => <div key={x.id} className="rounded-md border border-line p-3"><div className="mb-2 font-medium">{x.description} · {owedBy(x)} · <Money v={x.amount} c={x.currency} /></div><AdjustForm id={x.id} currency={x.currency} amount={x.amount} /></div>)}</div></Pop></div>}

          <Card title={t("Payment schedule")}>{rowsFor.length ? <div className="scroll-x"><table className="tbl" data-testid="schedule"><thead><tr><th>{t("Side")}</th><th>{t("Payment")}</th><th className="!text-end">{t("Amount")}</th><th>{t("Due when")}</th><th className="!text-end">{t("Covered")}</th><th className="!text-end">{t("Outstanding")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{rowsFor.map((x) => { const a = ref(x.applicationId), iv = inv.filter((i) => i.ob === x.id && i.status !== "DISCARDED"), list = steps(x); return list.map((r, n) => <tr key={r.key} className={x.status === "CANCELLED" ? "opacity-60" : ""}>
              {n === 0 && <td rowSpan={list.length} className="align-top">{t(x.direction === "IN" ? "We receive" : "We pay")}<div className="text-xs text-mute">{owedBy(x)}</div></td>}
              <td><div className="font-medium">{r.name}</div>{n === 0 && <div className="text-xs text-mute">{x.ref}{a && <> · {a.ref} {countryName(a.destination, l)}</>}{x.overrideReason && <> · {t("Special price")}: {x.overrideReason}</>}{x.status === "CANCELLED" && <> · {t("Cancelled")}</>}</div>}{n === 0 && x.status === "ACTIVE" && <AdvanceLine due={x.advanceDue} settled={x.settled} c={x.currency} t={t} out={x.direction === "OUT"} />}</td>
              <td className="text-end">{r.amount === null ? t("No charge") : <Money v={r.amount} c={x.currency} />}</td><td>{r.when}</td><td className="text-end"><Money v={r.covered} c={x.currency} /></td><td className="text-end"><Money v={r.left} c={x.currency} strong /></td><td>{chip(r.status)}</td>
              {n === 0 && <td rowSpan={list.length} className="align-top"><div className="flex flex-wrap justify-end gap-1">{iv.map((i) => <Link key={i.id} className="btn btn-sm" href={`/finance/invoices/${i.id}`}>{i.number ?? t("Draft")}</Link>)}
                {x.direction === "IN" && x.status === "ACTIVE" && x.mode === "PAID" && can(c, "finance.invoice") && Number(x.amount) - invoiced(x.id) > 0.0005 && !iv.some((i) => i.type === "INVOICE" && i.status === "DRAFT") && <Act action={draftInvoiceAction} data={{ obligationIds: x.id }}>{t(invoiced(x.id) > 0 ? "Invoice the additional amount" : "Invoice")}</Act>}
                {x.direction === "IN" && x.status === "ACTIVE" && x.mode === "PAID" && can(c, "finance.invoice") && Number(x.balance) > 0 && !iv.some((i) => i.type === "INVOICE" && i.status !== "CANCELLED") && <Pop className="btn btn-sm" label={t("Advance invoice")} title={`${t("Advance invoice")} · ${x.ref}`}><AdvanceInvoiceForm id={x.id} currency={x.currency} amount={Number(x.advanceDue) > 0 ? x.advanceDue : x.balance} /></Pop>}
                {Number(x.settled) > 0 && confirm && <Pop className="btn btn-sm" label={t("Refund")} title={t("Refund")}><RefundForm obligationId={x.id} currency={x.currency} max={x.settled} accounts={o.accounts} day={today()} payers={payers.filter((q) => q.obligation_id === x.id).map((q) => ({ v: `${q.party_type}:${q.party_id}`, l: `${q.party} (${q.net})` }))} /></Pop>}
                {x.status === "ACTIVE" && Number(x.amount) > 0 && plans && (x.direction === "IN" || costs) && <Pop wide className="btn btn-sm" label={t("Installments")} title={`${t("Installments")} · ${x.ref}`}><PlanForm id={x.id} currency={x.currency} total={x.amount} advance={Number(x.settled) > Number(x.advanceDue) ? x.settled : x.advanceDue} plan={plan(x.id).map((q) => ({ dueOn: q.due_on, amount: q.amount }))} day={today()} /></Pop>}
                {x.status === "ACTIVE" && x.mode === "PAID" && setPrice && <><Pop className="btn btn-sm" label={t("Correct")} title={t("Correct the agreed amount")}><AdjustForm id={x.id} currency={x.currency} amount={x.amount} /></Pop><Act action={cancelObligationAction} data={{ id: x.id }} reason={t("Cancel this amount")}>{t("Cancel")}</Act></>}</div></td>}
            </tr>); })}</tbody></table>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">{cur(income).map((cy) => <span key={cy}>{t("Remaining scheduled amount")}: <Money v={sumOf(income, "balance", cy)} c={cy} strong /></span>)}</div></div> : <Empty>{t("No amounts yet. Create an application first.")}</Empty>}
            <p className="hint mt-2">{t("A step is paid only when real payments cover it. An invoice or a plan never marks anything paid.")}</p></Card>

          {plans && income.some((x) => x.status === "ACTIVE" && Number(x.amount) > 0) && <div><Pop wide className="btn" label={t("Edit payment steps")} title={t("Edit payment steps")}><div className="space-y-4">{acc.obligations.filter((x) => x.status === "ACTIVE" && Number(x.amount) > 0 && (x.direction === "IN" || costs)).map((x) => <div key={x.id} className="rounded-md border border-line p-3"><div className="mb-2 font-medium">{x.description} · {owedBy(x)} · <Money v={x.amount} c={x.currency} /></div><PlanForm id={x.id} currency={x.currency} total={x.amount} advance={Number(x.settled) > Number(x.advanceDue) ? x.settled : x.advanceDue} plan={plan(x.id).map((q) => ({ dueOn: q.due_on, amount: q.amount }))} day={today()} /></div>)}</div></Pop></div>}

          {(can(c, "finance.invoice") || invList.length > 0) && <Card title={t("Invoices")} className="scroll-mt-20"><div id="invoices" />
            <p className="mb-3 text-mute">{t("Bill the payer (the agency when it pays, else the candidate) for due payment steps or a custom amount. An invoice never marks anything paid; record the payment when money arrives.")}</p>
            {can(c, "finance.invoice") && <InvoiceMaker steps={openSteps} />}
            {invList.length ? <div className="scroll-x mt-3"><table className="tbl"><thead><tr><th>{t("Number")}</th><th>{t("Type")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{invList.map((i) => <tr key={i.id}><td><Link className="link num" href={`/finance/invoices/${i.id}`}>{i.number ?? t("Draft")}</Link></td><td>{t(i.type === "CREDIT_NOTE" ? "Credit note" : "Invoice")}</td><td>{t(L.INV_STATUS[i.status] ?? i.status)}</td><td className="text-end">{i.status !== "DRAFT" && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`/api/pdf/invoice/${i.id}`}>PDF</a>}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-mute">{t("No invoice issued for this candidate yet.")}</p>}</Card>}

          <Card title={t("Payments and transactions")} right={payPop && <span className="flex flex-wrap gap-2">{payPop}</span>}>{acc.credit.length > 0 && <div className="mb-3"><Note tone="blue">{t("Advance, not used yet")}: {acc.credit.map((x) => <span key={x.id} className="me-3">{seePay ? <Link className="link" href={`/finance/payments/${x.id}`}>{x.receipt_no ?? x.number}</Link> : x.receipt_no} <Money v={x.unallocated} c={x.currency} /> {x.party_type !== "CANDIDATE" && <>({t(x.direction === "IN" ? "Received from" : "Paid to")} {x.party})</>}</span>)}</Note></div>}
            {acc.payments.length ? <div className="scroll-x"><table className="tbl" data-testid="payments"><thead><tr><th>{t("Date")}</th><th>{t("Number")}</th><th>{t("Who pays / who receives")}</th><th>{t("Type")}</th><th>{t("Method")}</th><th>{t("Received by")}</th><th className="!text-end">{t("Amount")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{acc.payments.map((p) => <tr key={p.id} className={["REVERSED", "REJECTED"].includes(p.status) ? "opacity-60" : ""}><td>{day(p.paid_on, l)}</td><td>{seePay ? <Link className="link num" href={`/finance/payments/${p.id}`}>{p.receipt_no ?? p.number}</Link> : <span className="num">{p.receipt_no ?? p.number}</span>}</td><td>{p.party}<div className="text-xs text-mute">{t(p.kind === "REFUND" ? "Refund" : p.direction === "IN" ? "We receive" : "We pay")}</div></td><td>{p.kind === "REFUND" ? t("Refund") : <span className={p.is_advance ? "font-medium text-navy" : ""}>{t(payName(p))}</span>}{p.unlinked && p.kind !== "REFUND" && <div className="text-xs text-amber-900">{t("Not used yet: nothing is owed by this payer")}</div>}</td><td>{t(L.METHOD[p.method])}{p.bank_ref && <div className="text-xs text-mute">{t("Reference")}: {p.bank_ref}</div>}</td><td>{p.entered ?? "—"}{p.note && <div dir="auto" className="text-xs text-mute">{p.note}</div>}</td><td className="text-end"><Money v={p.part} c={p.currency} /></td><td><Status t={t} code={p.status} map={L.MONEY_STATUS} /></td><td>{payActions(p)}</td></tr>)}</tbody></table></div> : <p className="text-mute">{t("No transactions recorded.")}</p>}
            <p className="hint mt-2">{t("Edit enters the corrected payment and reverses the wrong one; Void reverses it. Nothing is ever deleted: both stay here with who did it, when and why.")}</p></Card>

          <Card title={t("Financial transaction history")}>{events.length ? <div className="scroll-x"><table className="tbl" data-testid="money-history"><thead><tr><th>{t("Date")}</th><th>{t("Type")}</th><th>{t("Reference")}</th><th>{t("Description")}</th><th>{t("Recorded by")}</th><th className="!text-end">{t("Added to the amount owed")}</th><th className="!text-end">{t("Paid")}</th><th>{t("Status")}</th><th /></tr></thead><tbody>{events.map((e) => <tr key={e.key}>
            <td>{day(e.on, l)}</td><td className={e.paid ? "" : "font-medium"}>{t(e.kind)}</td><td>{e.href ? <Link className="link num" href={e.href}>{e.ref}</Link> : <span className="num">{e.ref}</span>}</td><td dir="auto">{e.text}</td><td>{e.by ?? "—"}</td>
            <td className="text-end">{e.owed !== undefined ? <Money v={e.owed} c={e.currency} /> : ""}</td><td className="text-end">{e.paid !== undefined ? <Money v={e.paid} c={e.currency} /> : ""}</td><td>{e.status ? <Status t={t} code={e.status} map={L.MONEY_STATUS} /> : ""}</td>
            <td><span className="flex flex-wrap gap-1">{e.back && takeBack && <Act action={reverseAdditionalAction} data={{ id: e.back }} reason={t("Why is this additional amount taken back?")}>{t("Take back")}</Act>}{e.pay && e.pay.status === "CONFIRMED" && <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`/api/pdf/receipt/${e.pay.id}`}>{t("Receipt")}</a>}</span></td></tr>)}</tbody></table></div> : <Empty>{t("No financial records yet.")}</Empty>}
            <p className="hint mt-2">{t("Additional amounts raise what is owed. Payments lower the balance once they are confirmed. Nothing here is ever deleted: a mistake is taken back with a new dated line.")}</p></Card>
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
