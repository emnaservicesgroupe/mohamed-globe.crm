// One report: filters, columns, sorting and grouping; the real document as a preview; print, PDF, Excel and save.
import Link from "next/link";
import { saveReportAction } from "@/app/actions";
import { load, staffPage } from "@/app/staff";
import { can } from "@/server/core";
import { REPORTS, type Params } from "@/server/lists";
import { cleanParams, fieldsFor, filterOptions, moduleOf, PRESETS, runReport } from "@/server/report-engine";
import { ActionForm, Check, F, Save } from "@/ui/client";
import { Card, Empty, Head, type SP } from "@/ui/kit";

const PERIODS = [["", "All dates"], ["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "This week"], ["next7", "Next 7 days"], ["month", "This month"], ["year", "This year"], ["custom", "Choose the dates"]];
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const { c, t, l } = await staffPage("candidates.edit", "candidates.view_all", "finance.view", "reports.view", "partners.view");
  const sp = await searchParams, p: Params = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v.filter(Boolean).join(",") : (v ?? "")]).filter(([, v]) => v !== ""));
  const key = p.m ?? "candidates", m = moduleOf(key), classic = !m && key in REPORTS;
  const r = await load(runReport(c, key, p, t, l));
  const opts = await filterOptions(t, l), fields = m ? fieldsFor(c, m) : [], shown = new Set(r.cols.map((x) => x.h));
  const qs = new URLSearchParams({ ...cleanParams(p), m: key }).toString(), api = `/api/report?${qs}`;
  const groups = r.groups, sel = (name: string) => (p[name] ?? "").split(",");
  const preset = PRESETS.find((x) => x.id === p.preset);
  return <>
    <Head title={r.title} sub={<span>{r.sub}{r.filters.length > 0 && <> · {r.filters.join(" · ")}</>}</span>}>
      <Link className="btn" href="/reports">{t("All reports")}</Link>
      <a className="btn btn-main" target="_blank" rel="noreferrer" href={`${api}&format=pdf&inline=1`}>{t("Print")}</a>
      <a className="btn" href={`${api}&format=pdf`}>{t("Download PDF")}</a>
      {can(c, "data.export") && <><a className="btn" href={`${api}&format=xlsx`}>Excel</a><a className="btn btn-sm" href={`${api}&format=csv`}>CSV</a></>}
    </Head>
    <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
      <div className="space-y-4 no-print">
        <Card title={t("Choose what to show")}>
          <form method="get" action="/reports/run" className="space-y-3" data-testid="report-form">
            <input type="hidden" name="m" value={key} />{preset && <input type="hidden" name="preset" value={preset.id} />}
            <div><label className="label" htmlFor="r-title">{t("Report title")}</label><input id="r-title" name="title" className="input" defaultValue={p.title ?? ""} placeholder={r.title} /></div>
            <div className="grid grid-cols-2 gap-2"><div className="col-span-2"><label className="label" htmlFor="r-period">{m?.date ? t(m.date.label) : t("Period")}</label><select id="r-period" name="period" className="input" defaultValue={p.period ?? (classic ? "month" : "")}>{PERIODS.filter(([v]) => !(classic && (v === "" || v === "tomorrow" || v === "next7"))).map(([v, x]) => <option key={v} value={v}>{t(x)}</option>)}</select></div>
              <div><label className="label" htmlFor="r-from">{t("From")}</label><input id="r-from" type="date" name="from" className="input" defaultValue={p.from} /></div><div><label className="label" htmlFor="r-to">{t("To")}</label><input id="r-to" type="date" name="to" className="input" defaultValue={p.to} /></div></div>
            {classic && <div><label className="label" htmlFor="r-cur">{t("Currency")}</label><select id="r-cur" name="currency" className="input" defaultValue={p.currency ?? ""}><option value="">{t("All currencies")}</option>{opts.currencies.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select></div>}
            {m?.filters.map((f) => f.kind === "check" ? <label key={f.key} className="flex items-center gap-2"><input type="checkbox" name={f.key} value="1" defaultChecked={!!p[f.key]} className="accent-navy" />{t(f.label)}</label>
              : f.kind === "text" ? <div key={f.key}><label className="label" htmlFor={`r-${f.key}`}>{t(f.label)}</label><input id={`r-${f.key}`} name={f.key} className="input" defaultValue={p[f.key] ?? ""} /></div>
              : <div key={f.key}><label className="label" htmlFor={`r-${f.key}`}>{t(f.label)}</label><select id={`r-${f.key}`} name={f.key} className="input" multiple={f.kind === "multi"} size={f.kind === "multi" ? Math.min(5, (opts[f.options ?? ""] ?? []).length + 1) : undefined} defaultValue={f.kind === "multi" ? sel(f.key) : (p[f.key] ?? "")}>{f.kind === "select" && <option value="">{t("All")}</option>}{(opts[f.options ?? ""] ?? []).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>{f.kind === "multi" && <p className="hint">{t("Hold Ctrl (or ⌘) to choose more than one.")}</p>}</div>)}
            {m && <>
              <fieldset><legend className="label">{t("Columns")}</legend><div className="max-h-64 space-y-0.5 overflow-y-auto rounded-md border border-line p-2">{fields.map((f) => <label key={f.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="cols" value={f.key} defaultChecked={shown.has(t(f.label))} className="accent-navy" />{t(f.label)}{f.sensitive && <span className="text-xs text-amber-900">· {t("personal")}</span>}</label>)}</div></fieldset>
              <div className="grid grid-cols-2 gap-2"><div><label className="label" htmlFor="r-sort">{t("Sort by")}</label><select id="r-sort" name="sort" className="input" defaultValue={p.sort ?? m.sort}>{fields.map((f) => <option key={f.key} value={f.key}>{t(f.label)}</option>)}</select></div>
                <div><label className="label" htmlFor="r-dir">{t("Order")}</label><select id="r-dir" name="dir" className="input" defaultValue={p.dir ?? "asc"}><option value="asc">{t("A to Z, smallest first")}</option><option value="desc">{t("Z to A, largest first")}</option></select></div>
                <div><label className="label" htmlFor="r-group">{t("Group by")}</label><select id="r-group" name="group" className="input" defaultValue={p.group ?? ""}><option value="">{t("No groups")}</option>{fields.filter((f) => f.group).map((f) => <option key={f.key} value={f.key}>{t(f.label)}</option>)}</select></div>
                <div><label className="label" htmlFor="r-layout">{t("Page")}</label><select id="r-layout" name="layout" className="input" defaultValue={p.layout ?? (m.landscape ? "landscape" : "portrait")}><option value="portrait">{t("A4 portrait")}</option><option value="landscape">{t("A4 landscape")}</option></select></div></div>
            </>}
            <button className="btn btn-main w-full">{t("Show the report")}</button>
          </form>
        </Card>
        <Card title={t("Save this report")}><ActionForm action={saveReportAction} className="space-y-2"><input type="hidden" name="module" value={key} /><input type="hidden" name="params" value={JSON.stringify(cleanParams(p))} /><F name="name" label={t("Name")} value={p.title ?? r.title} required />{can(c, "reports.view") && <Check name="shared" label={t("Everyone who may open this report can use it")} />}<p className="hint">{t("Only the choices are saved. The report always shows today's data.")}</p><Save>{t("Save this report")}</Save></ActionForm></Card>
      </div>
      <div className="min-w-0 space-y-4">
        {m?.hint && <p className="hint">{t(m.hint)}</p>}
        {r.summary.length > 0 && <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6" data-testid="report-summary">{r.summary.map(([k, v]) => <div key={k} className="rounded-md bg-sky p-3"><div className="text-xs text-mute">{k}</div><div className="num text-lg font-semibold text-navy" dir="ltr">{v}</div></div>)}</div>}
        <Card title={t("The document")} right={<span className="text-xs text-mute">{t("This is the PDF exactly as it prints")}</span>}><iframe title={t("Print preview")} src={`${api}&format=pdf&inline=1&preview=1`} className="h-[42rem] w-full rounded-md border border-line bg-white" /></Card>
        <Card title={`${t("Lines")}: ${r.rows.length}`}>{r.rows.length ? <div className="scroll-x"><table className="tbl" data-testid="report-table"><thead><tr>{r.cols.map((x) => <th key={x.h} className={x.num ? "!text-end" : ""}>{x.h}</th>)}</tr></thead><tbody>
          {r.rows.map((row, i) => <Rows key={i} g={groups?.[i]} newGroup={!!groups && (i === 0 || groups[i] !== groups[i - 1])} n={groups ? groups.filter((x) => x === groups[i]).length : 0} span={r.cols.length} row={row} nums={r.cols.map((x) => !!x.num)} />)}
        </tbody></table></div> : <Empty>{t("There is nothing to show for this choice")}</Empty>}
          {r.rows.length >= 5000 && <p className="hint mt-2">{t("Only the first 5,000 lines are shown. Narrow the filters.")}</p>}</Card>
      </div>
    </div>
  </>;
}
function Rows({ g, newGroup, n, span, row, nums }: { g?: string | null; newGroup: boolean; n: number; span: number; row: (string | number | null)[]; nums: boolean[] }) {
  return <>{newGroup && <tr className="bg-sky"><td colSpan={span} className="font-semibold text-navy">{g} <span className="text-mute">({n})</span></td></tr>}<tr>{row.map((v, i) => <td key={i} className={nums[i] ? "num text-end" : ""} dir="auto">{v ?? ""}</td>)}</tr></>;
}
