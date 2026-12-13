import { staffPage } from "@/app/staff";
import { campaignLists } from "@/server/campaign-lists";
import { CampaignForm } from "@/ui/campaign-form";
import { Head } from "@/ui/kit";
export default async function Page() { const { t, l } = await staffPage("campaigns.manage"), x = await campaignLists(t, l); return <><Head title={t("New campaign")} sub={t("Saving only makes a draft. Nothing is sent.")} /><CampaignForm content={{}} filter={{}} {...x} /></>; }
