import Link from "next/link";

/** The same button on every page: it opens the report page with this page's own report and filters. */
export function PrintReport({ m, params = {}, label }: { m: string; params?: Record<string, string | undefined>; label: string }) {
  const q = new URLSearchParams({ m, ...Object.fromEntries(Object.entries(params).filter((x): x is [string, string] => !!x[1])) });
  return <Link className="btn" href={`/reports/run?${q}`} data-testid="print-report">🖨 {label}</Link>;
}
