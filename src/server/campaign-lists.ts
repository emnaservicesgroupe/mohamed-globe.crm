import type { Locale, T } from "@/i18n/core";
import { db, s } from "@/db";
import { options } from "./lists";
export async function campaignLists(t: T, l: Locale) { const o = await options(t, l); return { templates: await db.select({ name: s.emailTemplates.name, content: s.emailTemplates.content }).from(s.emailTemplates), lists: [{ key: "nationality", label: t("Nationality"), options: o.countries }, { key: "destination", label: t("Destination"), options: o.destinations }, { key: "professionId", label: t("Profession"), options: o.professions }, { key: "stage", label: t("Stage"), options: o.stages }, { key: "agencyId", label: t("Agency"), options: o.agencies }, { key: "recruiterId", label: t("Recruitment company"), options: o.recruiters }] }; }
