import type { Locale, T } from "@/i18n/core";
import { options } from "@/server/lists";
/** Choices for outside people: never our employees or other companies. */
export async function outsideLists(t: T, l: Locale) { const o = await options(t, l); return { countries: o.countries, destinations: o.destinations, professions: o.professions, currencies: o.currencies, services: o.services, departments: [], agencies: [], recruiters: [], staff: [], employers: [] }; }
