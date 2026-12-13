"use client";
import { Banknote, Bell, Briefcase, Building2, CalendarDays, ChartColumn, Clock, FileCheck, Gauge, Globe, Handshake, History, IdCard, Inbox, Link2, Mail, Menu, Receipt, Route, Search, Settings, ShoppingCart, Table2, Tag, Users, Wallet, X, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { logoutAction } from "@/app/actions";
import { Assistant, type AiState } from "./assistant";
import { Act, useT } from "./client";
import { Lang } from "./lang";

const ICON: Record<string, LucideIcon> = { gauge: Gauge, calendar: CalendarDays, users: Users, route: Route, file: FileCheck, link: Link2, inbox: Inbox, building: Building2, handshake: Handshake, globe: Globe, briefcase: Briefcase, chart: ChartColumn, wallet: Wallet, receipt: Receipt, cart: ShoppingCart, tag: Tag, banknote: Banknote, table: Table2, mail: Mail, idcard: IdCard, clock: Clock, history: History, settings: Settings };
export type NavGroup = { title: string; items: { href: string; label: string; icon: string }[] };
export function Shell({ groups, user, unread, search, ai, children }: { groups: NavGroup[]; user: { name: string; role: string }; unread: number; search: boolean; ai: AiState | null; children: ReactNode }) {
  const path = usePathname(), t = useT(), [open, setOpen] = useState(false);
  const all = groups.flatMap((g) => g.items.map((i) => i.href)), now = all.filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
  const side = (
    <nav aria-label={t("Main menu")} className="flex h-full flex-col overflow-y-auto bg-navy p-3 text-white">
      <div className="mb-3 flex items-center gap-2.5 px-1"><Image src="/brand/gb-logo.png" alt="" width={38} height={38} className="rounded bg-white p-0.5" /><div className="leading-tight"><div className="font-semibold">Globe Bridge</div><div className="text-xs text-[#d9b877]">Solutions SHPK</div></div><button type="button" className="ms-auto p-2 lg:hidden" onClick={() => setOpen(false)} aria-label={t("Close")}><X size={18} /></button></div>
      {groups.map((g) => <div key={g.title} className="mb-2"><div className="px-2 py-1 text-xs text-[#a9bdd4]">{g.title}</div>{g.items.map((i) => { const I = ICON[i.icon] ?? Gauge, on = i.href === now; return <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={`flex items-center gap-2.5 rounded-md border-s-2 px-2 py-1.5 ${on ? "border-gold bg-navy2 font-medium" : "border-transparent text-[#dbe6f2] hover:bg-navy2"}`}><I size={16} aria-hidden />{i.label}</Link>; })}</div>)}
    </nav>
  );
  return (
    <div className="lg:ps-56">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">{t("Skip to the page")}</a>
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-56 lg:block">{side}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-navy/50" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 start-0 w-64">{side}</div></div>}
      <header className="bar sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-white px-3 py-2 sm:px-5">
        <button type="button" className="btn btn-sm lg:hidden" onClick={() => setOpen(true)} aria-label={t("Open menu")}><Menu size={18} /></button>
        {search ? <form action="/candidates" className="relative min-w-0 flex-1 sm:max-w-md"><Search size={15} className="absolute start-2.5 top-2.5 text-mute" aria-hidden /><input name="q" className="input ps-8" placeholder={t("Search name, reference, phone or passport")} aria-label={t("Search candidates")} /></form> : <span className="flex-1" />}
        <span className="ms-auto hidden sm:block"><Lang /></span>
        <Link href="/notifications" className="btn btn-sm relative" aria-label={`${t("Notifications")}: ${unread}`}><Bell size={16} />{unread > 0 && <span className="absolute -end-1.5 -top-1.5 rounded-full bg-red-700 px-1 text-[10px] text-white">{unread > 99 ? "99+" : unread}</span>}</Link>
        <Link href="/profile" className="hidden text-end leading-tight sm:block"><span className="block font-medium text-navy">{user.name}</span><span className="block text-xs text-mute">{user.role}</span></Link>
        <Link href="/profile" className="btn btn-sm sm:hidden" aria-label={t("My account")}><IdCard size={16} /></Link>
        <Act action={logoutAction} className="btn btn-sm">{t("Sign out")}</Act>
      </header>
      <main id="main" className="mx-auto max-w-[1400px] p-3 pb-24 sm:p-5 sm:pb-24">{children}</main>
      {ai && <Assistant state={ai} />}
    </div>
  );
}
