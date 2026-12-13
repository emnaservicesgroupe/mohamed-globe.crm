import Image from "next/image";
import { unsubscribeAction } from "@/app/actions";
import { getT } from "@/i18n/server";
import { ActionForm, Save } from "@/ui/client";
import { Lang } from "@/ui/lang";
export const metadata = { title: "E-mails" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) { const t = await getT(), { token } = await params; return <main className="flex min-h-screen items-center justify-center p-4"><div className="card w-full max-w-sm space-y-4"><div className="flex items-center gap-3"><Image src="/brand/gb-logo.png" alt="" width={48} height={48} /><b>Globe Bridge Solutions</b></div><h1>{t("Stop receiving news and greetings?")}</h1><p className="text-mute">{t("You still receive messages about your own application.")}</p><ActionForm action={unsubscribeAction}><input type="hidden" name="token" value={token} /><Save>{t("Yes, stop")}</Save></ActionForm><Lang /></div></main>; }
