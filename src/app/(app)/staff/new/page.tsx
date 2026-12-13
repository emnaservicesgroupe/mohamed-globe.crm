import { staffPage } from "@/app/staff";
import { userLists } from "@/server/user-lists";
import { Head } from "@/ui/kit";
import { UserForm } from "@/ui/user-form";
export default async function Page() { const { c, t, l } = await staffPage("staff.manage"); return <><Head title={t("Add an account")} /><UserForm {...(await userLists(c, t, l))} /></>; }
