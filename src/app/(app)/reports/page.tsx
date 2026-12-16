// The report centre: every ready-made report, the reports people saved, and the builder. All open the same report page.
import Link from "next/link";
import { removeReportAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { can } from "@/server/core";
import { mayReport } from "@/server/lists";
import { CLASSIC, mayOpen, moduleOf, MODULES, PRESETS, savedReports, type Section } from "@/server/report-engine";
import { Act } from "@/ui/client";
import { Card, Head } from "@/ui/kit";

const SECTIONS: [Section, string, string][] = [
  ["candidates", "Candidates", "Candidates by recruitment status, ready to print"],
  ["interviews", "Interviews", "Daily schedule and interviews without a result"],
  ["visa", "Work permits and visas", "Approvals, refusals, appointments and travel"],
  ["employers", "Employers and professions", "Company reports and candidates per profession"],
  ["accounting", "Money", "Payments, balances, revenue and profit"],
  ["staff", "Staff", "Performance of each employee"],
];
export default async function Page() {
  const { c, t } = await staffPage("candidates.edit", "candidates.view_all", "finance.view", "reports.view", "partners.view"), saved = await savedReports(c);
  const href = (m: string, p: Record<string, string>) => `/reports/run?${new URLSearchParams({ m, ...p })}`;
  return <>
    <Head title={t("Reports and printing")} sub={t("Choose a report, filter it, look at the document, then print it or download it. Every number comes from the CRM at the moment you open it.")}>
      <Link className="btn btn-main" href="/reports/run?m=candidates">{t("Build your own report")}</Link>
    </Head>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {SECTIONS.map(([key, title, sub]) => {
        const list = PRESETS.filter((x) => x.section === key && (() => { const m = moduleOf(x.module); return !!m && mayOpen(c, m); })());
        const classic = key === "accounting" ? CLASSIC.filter((x) => mayReport(c, x.name)) : [];
        if (!list.length && !classic.length) return null;
        return <Card key={key} title={t(title)}><p className="hint mb-2">{t(sub)}</p><ul className="space-y-1" data-section={key}>
          {list.map((x) => <li key={x.id}><Link className="link" href={href(x.module, { ...x.params, preset: x.id })}>{t(x.title)}</Link></li>)}
          {classic.map((x) => <li key={x.name}><Link className="link" href={href(x.name, { period: "month" })}>{t(x.title)}</Link></li>)}
        </ul></Card>;
      })}
      <Card title={t("Saved reports")}>{saved.length ? <ul className="space-y-1">{saved.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><Link className="link" href={href(r.module, { ...r.params, saved: r.id })}>{r.name}</Link><span className="flex items-center gap-2 text-xs text-mute">{r.shared && t("Shared")}{(r.createdBy === c.user.id || can(c, "staff.manage")) && <Act action={removeReportAction} data={{ id: r.id }} className="btn btn-sm" ask={t("Remove this saved report? The data stays; only the saved choice is removed.")}>{t("Remove")}</Act>}</span></li>)}</ul> : <p className="text-mute">{t("No saved reports yet. Build a report and press “Save this report”.")}</p>}</Card>
      <Card title={t("Report builder")}><p className="hint mb-2">{t("Start from any part of the CRM, then choose filters, columns, sorting and grouping.")}</p><ul className="space-y-1">{MODULES.filter((m) => mayOpen(c, m)).map((m) => <li key={m.key}><Link className="link" href={`/reports/run?m=${m.key}`}>{t(m.title)}</Link></li>)}</ul></Card>
    </div>
  </>;
}
