import { staffPage } from "@/app/staff";
import { can } from "@/server/core";
import { options } from "@/server/lists";
import { CandidateForm } from "@/ui/candidate-form";
import { Head } from "@/ui/kit";
export const metadata = { title: "New candidate" };
export default async function Page() { const { c, t, l } = await staffPage("candidates.edit"), o = await options(t, l); return <><Head title={t("Add a candidate")} sub={t("Only the first name is required. You can add the rest later.")} /><CandidateForm lists={o} assign={can(c, "candidates.view_all")} /></>; }
