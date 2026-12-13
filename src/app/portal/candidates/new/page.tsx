import { notFound } from "next/navigation";
import { portalPage } from "@/app/portal";
import { outsideLists } from "@/app/portal/lists";
import { CandidateForm } from "@/ui/candidate-form";
import { Head } from "@/ui/kit";
export default async function Page() { const { c, t, l } = await portalPage(); if (c.user.role !== "AGENCY_USER") notFound(); return <><Head title={t("Add a candidate")} sub={t("We check every new candidate. You add the documents in the next step.")} /><CandidateForm agency assign={false} lists={await outsideLists(t, l)} /></>; }
