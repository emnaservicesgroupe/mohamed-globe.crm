import Link from "next/link";
import { getT } from "@/i18n/server";
export default async function NotFound() { const t = await getT(); return <main className="mx-auto max-w-md p-10 text-center"><h1>{t("This page does not exist")}</h1><p className="my-3 text-mute">{t("It may have been moved, or you may not have access to it.")}</p><Link className="btn btn-main" href="/">{t("Back to the start")}</Link></main>; }
