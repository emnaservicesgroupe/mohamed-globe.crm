import { redirect } from "next/navigation";
import { getLocale, getT } from "@/i18n/server";
import { requireUser } from "@/server/auth";
/** Opens a page for an agency, employer or candidate account. */
export async function portalPage() { const c = await requireUser(); if (c.staff) redirect("/dashboard"); if (c.user.mustChangePassword) redirect("/change-password"); return { c, t: await getT(), l: await getLocale() }; }
