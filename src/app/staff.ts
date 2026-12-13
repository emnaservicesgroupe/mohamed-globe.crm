import { notFound } from "next/navigation";
import { getLocale, getT } from "@/i18n/server";
import type { Permission } from "@/lib/perms";
import { requireStaff } from "@/server/auth";
import { AppError, type Ctx } from "@/server/core";

/** Opens a staff page: who, language, and at least one of the needed permissions. Otherwise the page does not exist. */
export async function staffPage(...any: Permission[]) { const c = await requireStaff(); if (any.length && !any.some((p) => c.perms.has(p))) notFound(); return { c, t: await getT(), l: await getLocale() }; }
export async function load<T>(p: Promise<T>): Promise<T> { try { return await p; } catch (e) { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; } }
export type { Ctx };
