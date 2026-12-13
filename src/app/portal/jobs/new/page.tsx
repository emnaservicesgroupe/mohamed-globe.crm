import { notFound } from "next/navigation";
import { portalPage } from "@/app/portal";
import { outsideLists } from "@/app/portal/lists";
import { JobForm } from "@/ui/job-form";
import { Head } from "@/ui/kit";
export default async function Page() { const { c, t, l } = await portalPage(); if (c.user.role !== "EMPLOYER_USER") notFound(); return <><Head title={t("Ask for workers")} sub={t("We check your request and contact you.")} /><JobForm outside lists={await outsideLists(t, l)} /></>; }
