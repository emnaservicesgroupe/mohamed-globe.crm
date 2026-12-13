import { notFound } from "next/navigation";
import { staffPage } from "@/app/staff";
import { options } from "@/server/lists";
import { BusinessForm } from "@/ui/business-form";
import { Head } from "@/ui/kit";
const ADD: Record<string, string> = { employers: "Add an employer", agencies: "Add an agency", recruiters: "Add a recruitment company" };
export default async function Page({ params }: { params: Promise<{ kind: string }> }) { const { kind } = await params; if (!(kind in ADD)) notFound(); const { t, l } = await staffPage("partners.edit"), o = await options(t, l); return <><Head title={t(ADD[kind])} /><BusinessForm kind={kind} countries={o.countries} staff={o.staff} /></>; }
