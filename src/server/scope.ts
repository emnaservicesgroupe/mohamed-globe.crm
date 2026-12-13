import { and, eq, or, sql, type SQL } from "drizzle-orm";
import { db, s, type Q } from "@/db";
import { can, isUuid, notFound, type Ctx } from "./core";

/** The one rule for "which candidates may this person see". Every list, file, total and export uses it. */
export function candidateScope(c: Ctx): SQL | undefined {
  if (c.staff) return can(c, "candidates.view_all") ? undefined : or(eq(s.candidates.assignedTo, c.user.id), eq(s.candidates.createdBy, c.user.id), sql`exists (select 1 from applications ax where ax.candidate_id = ${s.candidates.id} and ax.assigned_to = ${c.user.id})`);
  if (c.user.role === "AGENCY_USER" && c.user.agencyId) return eq(s.candidates.agencyId, c.user.agencyId);
  if (c.user.role === "CANDIDATE_USER" && c.user.candidateId) return eq(s.candidates.id, c.user.candidateId);
  return sql`false`;
}
/** Out of scope looks exactly like "does not exist". */
export async function candidateInScope(c: Ctx, id: string, q: Q = db) {
  if (!isUuid(id)) throw notFound();
  const [row] = await q.select().from(s.candidates).where(and(eq(s.candidates.id, id), candidateScope(c)));
  if (!row) throw notFound();
  return row;
}
export async function applicationInScope(c: Ctx, id: string, q: Q = db) {
  if (!isUuid(id)) throw notFound();
  const [row] = await q.select({ a: s.applications }).from(s.applications).innerJoin(s.candidates, eq(s.candidates.id, s.applications.candidateId)).where(and(eq(s.applications.id, id), candidateScope(c)));
  if (!row) throw notFound();
  return row.a;
}
