// A new candidate with the first application, its price and the money received now: saved together, or not at all.
import type { Currency } from "@/lib/money";
import { AppError, need, type Ctx } from "./core";
import { addAdditionalAmount, recordPayment, type MoneyPlan, type PaymentInput } from "./finance";
import { and, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { createApplication, createCandidate } from "./people";

export type Intake = {
  candidate: unknown; allowSimilar?: boolean; professions?: string[]; key: string;
  /** The first application. The fee comes from the price list; `special` is a manager's different price. */
  application?: { destination: string; serviceId?: string | null; special?: { amount: string; currency: Currency; advance?: string | null; reason: string } } | null;
  /** A new amount agreed on top of the price, with its reason. Only for people who set prices. */
  addition?: { amount: string; reason: string } | null;
  /** Money received now. */
  payment?: Omit<PaymentInput, "direction" | "partyType" | "partyId" | "idempotencyKey" | "applicationId"> | null;
};
export async function registerCandidate(c: Ctx, i: Intake) {
  need(c, "candidates.edit");
  if (i.payment) need(c, "finance.record");
  return db.transaction(async (tx) => {
    const k = await createCandidate(c, i.candidate, { allowSimilar: i.allowSimilar, professions: i.professions }, tx);
    let applicationId: string | null = null;
    if (i.application?.destination) {
      const plan: MoneyPlan = i.application.special ? { candidate: i.application.special } : {};
      applicationId = (await createApplication(c, k.id, { destination: i.application.destination, serviceId: i.application.serviceId ?? null, payer: "CANDIDATE", idempotencyKey: `${i.key}:app` }, plan, tx)).id;
    }
    if (i.addition) {
      const [o] = applicationId ? await tx.select({ id: s.obligations.id }).from(s.obligations).where(and(eq(s.obligations.applicationId, applicationId), eq(s.obligations.partyType, "CANDIDATE"), eq(s.obligations.category, "SERVICE"), eq(s.obligations.status, "ACTIVE"))) : [];
      if (!o) throw new AppError("An additional amount needs the candidate's price first");
      await addAdditionalAmount(c, { obligationId: o.id, amount: i.addition.amount, reason: i.addition.reason, idempotencyKey: `${i.key}:add` }, tx);
    }
    const payment = i.payment ? await recordPayment(c, { ...i.payment, direction: "IN", partyType: "CANDIDATE", partyId: k.id, applicationId, idempotencyKey: `${i.key}:pay` }, tx) : null;
    return { candidate: k, applicationId, payment };
  });
}
