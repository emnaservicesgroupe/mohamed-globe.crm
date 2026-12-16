CREATE TABLE "installments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"obligation_id" uuid NOT NULL,
	"no" integer NOT NULL,
	"due_on" date NOT NULL,
	"amount" numeric(14, 3) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replaced_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "for_candidate_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "refund_of" uuid;--> statement-breakpoint
ALTER TABLE "installments" ADD CONSTRAINT "installments_obligation_id_obligations_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."obligations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installments" ADD CONSTRAINT "installments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "installments_live_uq" ON "installments" USING btree ("obligation_id","no") WHERE replaced_at is null;--> statement-breakpoint
CREATE INDEX "installments_due_ix" ON "installments" USING btree ("due_on");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_for_candidate_id_candidates_id_fk" FOREIGN KEY ("for_candidate_id") REFERENCES "public"."candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_of_payments_id_fk" FOREIGN KEY ("refund_of") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_for_ix" ON "payments" USING btree ("for_candidate_id");--> statement-breakpoint
CREATE INDEX "payments_refund_ix" ON "payments" USING btree ("refund_of");--> statement-breakpoint
ALTER TABLE installments ADD CONSTRAINT installments_amount_ck CHECK (amount > 0 AND no > 0);
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_for_ck CHECK (for_candidate_id IS NULL OR party_type IN ('AGENCY','EMPLOYER','SUPPLIER'));
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_refund_of_ck CHECK (refund_of IS NULL OR kind = 'REFUND');
--> statement-breakpoint
CREATE TRIGGER no_delete BEFORE DELETE ON installments FOR EACH ROW EXECUTE FUNCTION gb_no_delete();
--> statement-breakpoint
CREATE FUNCTION gb_installment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'replaced_at' IS DISTINCT FROM to_jsonb(OLD) - 'replaced_at' OR OLD.replaced_at IS NOT NULL THEN
    RAISE EXCEPTION 'PLAN_LOCKED: make a new plan instead';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER installment_guard BEFORE UPDATE ON installments FOR EACH ROW EXECUTE FUNCTION gb_installment_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION gb_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.amount, NEW.currency, NEW.direction, NEW.kind, NEW.party_type, NEW.party_id, NEW.paid_on, NEW.account_id, NEW.method, NEW.number, NEW.idempotency_key, NEW.for_candidate_id, NEW.refund_of)
     IS DISTINCT FROM (OLD.amount, OLD.currency, OLD.direction, OLD.kind, OLD.party_type, OLD.party_id, OLD.paid_on, OLD.account_id, OLD.method, OLD.number, OLD.idempotency_key, OLD.for_candidate_id, OLD.refund_of) THEN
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
--> statement-breakpoint
-- An unused advance can be given back, never more than what is unused.
CREATE FUNCTION gb_advance_back_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p payments; used numeric;
BEGIN
  IF NEW.refund_of IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO p FROM payments WHERE id = NEW.refund_of FOR UPDATE;
  IF p.status <> 'CONFIRMED' OR p.kind <> 'PAYMENT' THEN RAISE EXCEPTION 'ADVANCE_CLOSED'; END IF;
  IF p.currency <> NEW.currency THEN RAISE EXCEPTION 'CURRENCY_MISMATCH'; END IF;
  IF p.party_type <> NEW.party_type OR p.party_id IS DISTINCT FROM NEW.party_id THEN RAISE EXCEPTION 'PARTY_MISMATCH'; END IF;
  IF p.direction = NEW.direction THEN RAISE EXCEPTION 'DIRECTION_MISMATCH'; END IF;
  SELECT coalesce((SELECT sum(amount) FROM allocations WHERE payment_id = p.id), 0) + coalesce((SELECT sum(amount) FROM payments WHERE refund_of = p.id AND status IN ('PENDING','CONFIRMED')), 0) INTO used;
  IF used + NEW.amount > p.amount THEN RAISE EXCEPTION 'OVER_ALLOCATED: more than the unused advance'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER advance_back_guard BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION gb_advance_back_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION gb_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p payments; o obligations; used numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'ALLOCATION_LOCKED: remove it and add a new one'; END IF;
  SELECT * INTO p FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT * INTO o FROM obligations WHERE id = NEW.obligation_id FOR UPDATE;
  IF p.status NOT IN ('PENDING','CONFIRMED') THEN RAISE EXCEPTION 'ALLOCATION_CLOSED_PAYMENT'; END IF;
  IF p.refund_of IS NOT NULL THEN RAISE EXCEPTION 'ADVANCE_RETURNED: this money went back'; END IF;
  IF p.currency <> o.currency THEN RAISE EXCEPTION 'CURRENCY_MISMATCH'; END IF;
  -- Money from a company may pay a candidate's own amount only when it was given for exactly that candidate.
  IF (p.party_type <> o.party_type OR p.party_id IS DISTINCT FROM o.party_id)
     AND NOT (p.for_candidate_id IS NOT NULL AND o.direction = 'IN' AND o.party_type = 'CANDIDATE' AND o.party_id = p.for_candidate_id) THEN RAISE EXCEPTION 'PARTY_MISMATCH'; END IF;
  IF (p.kind = 'PAYMENT' AND p.direction <> o.direction) OR (p.kind = 'REFUND' AND p.direction = o.direction) THEN RAISE EXCEPTION 'DIRECTION_MISMATCH'; END IF;
  SELECT coalesce((SELECT sum(amount) FROM allocations WHERE payment_id = NEW.payment_id), 0) + coalesce((SELECT sum(amount) FROM payments WHERE refund_of = NEW.payment_id AND status IN ('PENDING','CONFIRMED')), 0) INTO used;
  IF used + NEW.amount > p.amount THEN RAISE EXCEPTION 'OVER_ALLOCATED: more than the payment'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP VIEW v_payments;
--> statement-breakpoint
-- unallocated = the advance: received or paid, and not used or given back yet.
CREATE VIEW v_payments AS
SELECT p.*, coalesce(l.allocated, 0) AS allocated, coalesce(r.returned, 0) AS returned,
  CASE WHEN p.refund_of IS NOT NULL THEN 0 ELSE p.amount - coalesce(l.allocated, 0) - coalesce(r.returned, 0) END AS unallocated
FROM payments p
LEFT JOIN LATERAL (SELECT sum(amount) AS allocated FROM allocations x WHERE x.payment_id = p.id) l ON true
LEFT JOIN LATERAL (SELECT sum(amount) AS returned FROM payments x WHERE x.refund_of = p.id AND x.status IN ('PENDING','CONFIRMED')) r ON true;
--> statement-breakpoint
-- Money pays the oldest installment first. What is paid is computed from the ledger, never typed.
CREATE VIEW v_installments AS
SELECT i.id, i.obligation_id, i.no, i.due_on, i.amount, w.n AS count, v.ref, v.description, v.direction, v.currency, v.party_type, v.party_id, v.party_label, v.candidate_id, v.application_id,
  least(i.amount, greatest(0, v.settled - w.before)) AS paid, i.amount - least(i.amount, greatest(0, v.settled - w.before)) AS remaining
FROM installments i
JOIN (SELECT id, count(*) OVER (PARTITION BY obligation_id)::int AS n, coalesce(sum(amount) OVER (PARTITION BY obligation_id ORDER BY no ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before FROM installments WHERE replaced_at IS NULL) w ON w.id = i.id
JOIN v_obligations v ON v.id = i.obligation_id
WHERE v.status = 'ACTIVE';
