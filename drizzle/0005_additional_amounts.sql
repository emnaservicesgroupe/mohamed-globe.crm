ALTER TABLE "obligation_adjustments" ADD COLUMN "kind" text DEFAULT 'CORRECTION' NOT NULL;--> statement-breakpoint
ALTER TABLE "obligation_adjustments" ADD COLUMN "reverses" uuid;--> statement-breakpoint
ALTER TABLE "obligation_adjustments" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "pay_type" text;--> statement-breakpoint
ALTER TABLE "obligation_adjustments" ADD CONSTRAINT "obligation_adjustments_reverses_obligation_adjustments_id_fk" FOREIGN KEY ("reverses") REFERENCES "public"."obligation_adjustments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "adjustments_key_uq" ON "obligation_adjustments" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "adjustments_reverses_uq" ON "obligation_adjustments" USING btree ("reverses");--> statement-breakpoint
ALTER TABLE "obligation_adjustments" ADD CONSTRAINT "adjustments_kind_ck" CHECK (kind IN ('CORRECTION','ADDITIONAL'));--> statement-breakpoint
ALTER TABLE "obligation_adjustments" ADD CONSTRAINT "adjustments_additional_ck" CHECK (kind = 'ADDITIONAL' OR reverses IS NULL);--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_pay_type_ck" CHECK (pay_type IS NULL OR pay_type IN ('ADVANCE','INSTALLMENT','ADDITIONAL'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION gb_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.amount, NEW.currency, NEW.direction, NEW.kind, NEW.party_type, NEW.party_id, NEW.paid_on, NEW.account_id, NEW.method, NEW.number, NEW.idempotency_key, NEW.for_candidate_id, NEW.refund_of, NEW.pay_type)
     IS DISTINCT FROM (OLD.amount, OLD.currency, OLD.direction, OLD.kind, OLD.party_type, OLD.party_id, OLD.paid_on, OLD.account_id, OLD.method, OLD.number, OLD.idempotency_key, OLD.for_candidate_id, OLD.refund_of, OLD.pay_type) THEN
    RAISE EXCEPTION 'PAYMENT_LOCKED: the money fields of a payment never change; reverse it and enter it again';
  END IF;
  IF OLD.receipt_no IS NOT NULL AND NEW.receipt_no IS DISTINCT FROM OLD.receipt_no THEN RAISE EXCEPTION 'PAYMENT_LOCKED: receipt number'; END IF;
  IF NEW.status <> OLD.status AND NOT ((OLD.status = 'PENDING' AND NEW.status IN ('CONFIRMED','REJECTED')) OR (OLD.status = 'CONFIRMED' AND NEW.status = 'REVERSED')) THEN
    RAISE EXCEPTION 'PAYMENT_STATUS: % cannot become %', OLD.status, NEW.status;
  END IF;
  IF NEW.status = 'REVERSED' AND OLD.status <> 'REVERSED' AND EXISTS (SELECT 1 FROM payments r WHERE r.refund_of = NEW.id AND r.status IN ('PENDING','CONFIRMED')) THEN
    RAISE EXCEPTION 'ADVANCE_RETURNED: a part of this advance was given back';
  END IF;
  RETURN NEW;
END $$;
