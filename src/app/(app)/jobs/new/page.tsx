import { staffPage } from "@/app/staff";
import { options } from "@/server/lists";
import { JobForm } from "@/ui/job-form";
import { Head, str, type SP } from "@/ui/kit";
export default async function Page({ searchParams }: { searchParams: Promise<SP> }) { const { t, l } = await staffPage("jobs.edit"), o = await options(t, l); return <><Head title={t("Add a job")} /><JobForm lists={o} v={{ employerId: str((await searchParams).employer) }} /></>; }
