// The owner's report: "I added an amount for a candidate and nothing changed."
// A payment that is waiting, or that no charge of that payer can use, must still show in the candidate's history.
import { beforeAll, describe, expect, it } from "vitest";
import { today, type Ctx } from "@/server/core";
import * as F from "@/server/finance";
import { createCandidate } from "@/server/people";
import { account, key, user } from "./helpers";

let boss: Ctx, recruiter: Ctx, eur = "", kid = "";
beforeAll(async () => {
  boss = await user("SUPER_ADMIN"); recruiter = await user("RECRUITER"); eur = await account("EUR");
  kid = (await createCandidate(recruiter, { firstName: "Visible", lastName: "Money" })).id;
});

describe("money of a candidate who owes nothing yet", () => {
  it("a waiting payment shows in the history, marked as not used", async () => {
    const p = await F.recordPayment(recruiter, { direction: "IN", partyType: "CANDIDATE", partyId: kid, amount: "700", currency: "EUR", method: "CASH", accountId: eur, paidOn: today(), idempotencyKey: key() });
    const acc = await F.candidateAccount(boss, kid), row = acc.payments.find((x) => x.id === p.id)!;
    expect(row).toBeTruthy(); expect(row.status).toBe("PENDING"); expect(row.unlinked).toBe(true); expect(Number(row.part)).toBe(700);
    expect(acc.summary).toEqual([]); // nothing agreed: no balance is invented
  });

  it("after confirmation it is still listed, and waits as the candidate's money", async () => {
    const acc0 = await F.candidateAccount(boss, kid), p = acc0.payments[0];
    await F.confirmPayment(boss, p.id);
    const acc = await F.candidateAccount(boss, kid), row = acc.payments.find((x) => x.id === p.id)!;
    expect(row.status).toBe("CONFIRMED"); expect(row.unlinked).toBe(true);
    expect(acc.credit.some((x) => x.id === p.id && Number(x.unallocated) === 700)).toBe(true);
  });
});
