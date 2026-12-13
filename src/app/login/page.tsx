import Image from "next/image";
import { redirect } from "next/navigation";
import { codeAction, loginAction } from "@/app/actions";
import { getT } from "@/i18n/server";
import { currentCtx } from "@/server/auth";
import { ActionForm, F, Save } from "@/ui/client";
import { Lang } from "@/ui/lang";
export const metadata = { title: "Login" };
export default async function Login({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const t = await getT(), code = (await searchParams).step === "code";
  if (await currentCtx()) redirect("/");
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy p-4">
      <div className="w-full max-w-sm rounded-xl border-t-4 border-gold bg-white p-6">
        <div className="mb-5"><Image src="/brand/gb-logo.png" alt="Globe Bridge Solutions" width={304} height={52} className="mb-4 h-auto w-full" priority /><div><h1>Globe Bridge CRM</h1><p className="text-mute">{t("Recruitment and visa management")}</p></div></div>
        {code ? <ActionForm action={codeAction} className="space-y-3"><F name="code" label={t("Code from your authenticator app")} required autoComplete="one-time-code" inputMode="numeric" /><Save className="btn btn-main w-full">{t("Continue")}</Save></ActionForm>
          : <ActionForm action={loginAction} className="space-y-3"><F name="email" type="email" label={t("E-mail")} required autoComplete="username" /><F name="password" type="password" label={t("Password")} required autoComplete="current-password" /><Save className="btn btn-main w-full">{t("Sign in")}</Save></ActionForm>}
        <p className="hint mt-4">{t("Forgot your password? Ask your manager for a new one.")}</p>
        <div className="mt-4"><Lang className="w-full" /></div>
      </div>
    </main>
  );
}
