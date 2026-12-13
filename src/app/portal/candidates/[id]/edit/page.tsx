import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { portalPage } from "@/app/portal";
import { outsideLists } from "@/app/portal/lists";
import { load } from "@/app/staff";
import { db, s } from "@/db";
import { candidateInScope } from "@/server/scope";
import { CandidateForm } from "@/ui/candidate-form";
import { Head } from "@/ui/kit";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { c, t, l } = await portalPage(), k = await load(candidateInScope(c, (await params).id)); if (c.user.role !== "AGENCY_USER" || k.status !== "DRAFT") notFound();
  const pr = await db.select().from(s.candidateProfessions).where(eq(s.candidateProfessions.candidateId, k.id)), { notes: _n, assignedTo: _a, recruiterId: _r, extraction: _e, unsubToken: _u, ...v } = k;
  return <><Head title={t("Edit")} /><CandidateForm agency assign={false} v={v} professions={pr.map((x) => x.professionId)} lists={await outsideLists(t, l)} /></>;
}
