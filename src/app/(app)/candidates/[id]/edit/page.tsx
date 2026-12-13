import { eq } from "drizzle-orm";
import Link from "next/link";
import { load, staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { can } from "@/server/core";
import { options } from "@/server/lists";
import { fullName } from "@/server/people";
import { candidateInScope } from "@/server/scope";
import { CandidateForm } from "@/ui/candidate-form";
import { HIDDEN } from "@/lib/labels";
import { Head } from "@/ui/kit";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { c, t, l } = await staffPage("candidates.edit"), k = await load(candidateInScope(c, (await params).id)), o = await options(t, l), pr = await db.select().from(s.candidateProfessions).where(eq(s.candidateProfessions.candidateId, k.id));
  const { extraction: _e, unsubToken: _u, passportNorm: _n, ...rest } = k, v = { ...rest, passportNo: k.passportNo && !can(c, "documents.private") ? HIDDEN : k.passportNo };
  return <><Head title={t("Edit {name}", { name: fullName(k) })} sub={k.ref}><Link className="btn" href={`/candidates/${k.id}`}>{t("Back")}</Link></Head><CandidateForm key={k.version} v={v} lists={o} professions={pr.map((x) => x.professionId)} assign={can(c, "candidates.view_all")} /></>;
}
