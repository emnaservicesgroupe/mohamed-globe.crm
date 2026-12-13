import Image from "next/image";
import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { portalPage } from "@/app/portal";
import { ROLE } from "@/lib/labels";
import { Act } from "@/ui/client";
import { Lang } from "@/ui/lang";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { c, t } = await portalPage();
  return <><header className="bar border-b-2 border-gold bg-navy text-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2.5"><Link href="/portal" className="flex items-center gap-2.5"><Image src="/brand/gb-logo.png" alt="" width={38} height={38} className="rounded bg-white p-0.5" /><span className="font-semibold">Globe Bridge Solutions</span></Link><span className="ms-auto hidden text-end text-xs sm:block"><b className="block text-sm">{c.user.name}</b>{t(ROLE[c.user.role])}</span><Lang /><Act action={logoutAction} className="btn btn-sm">{t("Sign out")}</Act></div></header><main className="mx-auto max-w-6xl p-3 sm:p-5">{children}</main></>;
}
