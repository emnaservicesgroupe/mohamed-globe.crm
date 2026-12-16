import { eq } from "drizzle-orm";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can, today } from "@/server/core";
import { resolvePrice } from "@/server/finance";
import { options } from "@/server/lists";
import { CandidateForm } from "@/ui/candidate-form";
import { Head } from "@/ui/kit";
export const metadata = { title: "New candidate" };
export default async function Page() {
  const { c, t, l } = await staffPage("candidates.edit"), o = await options(t, l), apps = can(c, "applications.edit"), record = can(c, "finance.record");
  // The price list decides the fee: the form only shows it. Only the manager may write a different one.
  const prices = apps ? Object.fromEntries(await Promise.all((await db.select().from(s.services).where(eq(s.services.active, true))).map(async (v) => { const p = await resolvePrice(db, "CANDIDATE", null, v.id); return [v.id, p ? { mode: p.mode, amount: p.amount, currency: p.currency, advance: p.advance } : null] as const; }))) : {};
  return <><Head title={t("Add a candidate")} sub={t("Only the first name is required. You can add the rest later.")} /><CandidateForm lists={o} assign={can(c, "candidates.view_all")} money={{ prices, accounts: o.accounts, apps, record, price: can(c, "finance.price"), confirm: can(c, "finance.confirm"), day: today() }} /></>;
}
