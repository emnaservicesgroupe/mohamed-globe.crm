import type { Metadata, Viewport } from "next";
import "./globals.css";
import { dictFor } from "@/i18n/core";
import { getLocale } from "@/i18n/server";
import { I18n } from "@/ui/client";

export const metadata: Metadata = { title: { default: "Globe Bridge CRM", template: "%s · Globe Bridge CRM" }, robots: { index: false, follow: false }, icons: { icon: "/brand/gb-logo.png" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0A2342" };
export const dynamic = "force-dynamic";
export default async function Root({ children }: { children: React.ReactNode }) {
  const l = await getLocale();
  return <html lang={l} dir={l === "ar" ? "rtl" : "ltr"}><body>{process.env.APP_MODE === "practice" && <div className="bg-gold px-3 py-1 text-center text-xs font-semibold text-navy">PRACTICE COPY · TEST DATA ONLY · نسخة تجريبية</div>}<I18n d={dictFor(l)} l={l}>{children}</I18n></body></html>;
}
