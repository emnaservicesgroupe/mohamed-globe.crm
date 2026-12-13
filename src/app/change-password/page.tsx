import { changePasswordAction, logoutAction } from "@/app/actions";
import { getT } from "@/i18n/server";
import { requireUser } from "@/server/auth";
import { Act, ActionForm, F, Save } from "@/ui/client";
export default async function Page() {
  const c = await requireUser(), t = await getT();
  return <main className="flex min-h-screen items-center justify-center p-4"><div className="card w-full max-w-sm"><h1 className="mb-1">{t("Choose your own password")}</h1><p className="mb-4 text-mute">{c.user.email}</p>
    <ActionForm action={changePasswordAction} className="space-y-3"><F name="current" type="password" label={t("Current password")} required autoComplete="current-password" /><F name="next" type="password" label={t("New password")} hint={t("At least 10 characters with letters and numbers")} required autoComplete="new-password" /><F name="again" type="password" label={t("New password again")} required autoComplete="new-password" /><Save /></ActionForm>
    <div className="mt-4"><Act action={logoutAction} className="btn btn-sm">{t("Sign out")}</Act></div></div></main>;
}
