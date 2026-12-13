"use client";
import { useT } from "@/ui/client";
export default function Failed({ reset }: { error: Error & { digest?: string }; reset: () => void }) { const t = useT(); return <main className="mx-auto max-w-md p-10 text-center"><h1>{t("This page could not be opened")}</h1><p className="my-3 text-mute">{t("Nothing was changed. Please try again.")}</p><button className="btn btn-main" onClick={reset}>{t("Try again")}</button></main>; }
