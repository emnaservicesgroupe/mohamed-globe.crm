-- Money rules enforced by the database itself, below the application code.

ALTER TABLE price_terms ADD CONSTRAINT price_terms_mode_ck CHECK ((mode = 'FREE' AND amount = 0 AND advance = 0) OR (mode = 'PAID' AND amount > 0 AND advance >= 0 AND advance <= amount));
ALTER TABLE obligations ADD CONSTRAINT obligations_mode_ck CHECK ((mode = 'FREE' AND agreed_amount = 0) OR (mode = 'PAID' AND agreed_amount > 0));
ALTER TABLE obligations ADD CONSTRAINT obligations_direction_ck CHECK ((direction = 'IN') = (category IN ('SERVICE','EMPLOYER_FEE','OTHER_INCOME')));
ALTER TABLE obligations ADD CONSTRAINT obligations_party_ck CHECK (party_id IS NOT NULL OR party_type = 'VENDOR');
ALTER TABLE payments ADD CONSTRAINT payments_amount_ck CHECK (amount > 0);
ALTER TABLE payments ADD CONSTRAINT payments_party_ck CHECK (party_id IS NOT NULL OR party_type = 'VENDOR');
ALTER TABLE payments ADD CONSTRAINT payments_confirmed_ck CHECK (status <> 'CONFIRMED' OR (confirmed_at IS NOT NULL AND receipt_no IS NOT NULL));
ALTER TABLE allocations ADD CONSTRAINT allocations_amount_ck CHECK (amount > 0);
ALTER TABLE expenses ADD CONSTRAINT expenses_amount_ck CHECK (amount > 0);
ALTER TABLE invoices ADD CONSTRAINT invoices_issued_ck CHECK (status NOT IN ('ISSUED','CANCELLED') OR (number IS NOT NULL AND issue_date IS NOT NULL AND snapshot IS NOT NULL));
ALTER TABLE exchange_rates ADD CONSTRAINT exchange_rates_ck CHECK (rate > 0 AND base <> quote);
ALTER TABLE payroll_items ADD CONSTRAINT payroll_items_ck CHECK (base >= 0 AND commission >= 0 AND bonus >= 0 AND deduction >= 0 AND (deduction = 0 OR coalesce(deduction_reason,'') <> ''));
ALTER TABLE candidates ADD CONSTRAINT candidates_passport_dates_ck CHECK (passport_expires_on IS NULL OR passport_issued_on IS NULL OR passport_expires_on > passport_issued_on);
--> statement-breakpoint
CREATE FUNCTION gb_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'HISTORY_IS_PERMANENT: % cannot be changed or deleted', TG_TABLE_NAME; END $$;
--> statement-breakpoint
CREATE FUNCTION gb_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'NEVER_DELETED: rows of % are archived or cancelled, never deleted', TG_TABLE_NAME; END $$;
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['audit_logs','stage_history','obligation_adjustments','share_events','tool_logs'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gb_append_only()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['candidates','applications','employers','agencies','recruiters','documents','obligations','payments','invoices','expenses','price_terms','agreements','employer_reviews','share_links'] LOOP
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION gb_no_delete()', t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION gb_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.amount, NEW.currency, NEW.direction, NEW.kind, NEW.party_type, NEW.party_id, NEW.paid_on, NEW.account_id, NEW.method, NEW.number, NEW.idempotency_key)
     IS DISTINCT FROM (OLD.amount, OLD.currency, OLD.direction, OLD.kind, OLD.party_type, OLD.party_id, OLD.paid_on, OLD.account_id, OLD.method, OLD.number, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'PAYMENT_LOCKED: the money fields of a payment never change; reverse it and enter it again';
  END IF;
  IF OLD.receipt_no IS NOT NULL AND NEW.receipt_no IS DISTINCT FROM OLD.receipt_no THEN RAISE EXCEPTION 'PAYMENT_LOCKED: receipt number'; END IF;
  IF NEW.status <> OLD.status AND NOT ((OLD.status = 'PENDING' AND NEW.status IN ('CONFIRMED','REJECTED')) OR (OLD.status = 'CONFIRMED' AND NEW.status = 'REVERSED')) THEN
    RAISE EXCEPTION 'PAYMENT_STATUS: % cannot become %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_guard BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION gb_payment_guard();
--> statement-breakpoint
CREATE FUNCTION gb_obligation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.agreed_amount, NEW.currency, NEW.direction, NEW.category, NEW.mode, NEW.party_type, NEW.party_id, NEW.application_id, NEW.candidate_id, NEW.ref)
     IS DISTINCT FROM (OLD.agreed_amount, OLD.currency, OLD.direction, OLD.category, OLD.mode, OLD.party_type, OLD.party_id, OLD.application_id, OLD.candidate_id, OLD.ref) THEN
    RAISE EXCEPTION 'AGREED_PRICE_LOCKED: add a correction with a reason instead';
  END IF;
  IF OLD.recognised_on IS NOT NULL AND NEW.recognised_on IS DISTINCT FROM OLD.recognised_on THEN RAISE EXCEPTION 'AGREED_PRICE_LOCKED: due date of record'; END IF;
  IF OLD.status = 'CANCELLED' AND NEW.status <> 'CANCELLED' THEN RAISE EXCEPTION 'AGREED_PRICE_LOCKED: cancelled'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER obligation_guard BEFORE UPDATE ON obligations FOR EACH ROW EXECUTE FUNCTION gb_obligation_guard();
--> statement-breakpoint
CREATE FUNCTION gb_adjustment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric; st text;
BEGIN
  SELECT agreed_amount, status INTO total, st FROM obligations WHERE id = NEW.obligation_id FOR UPDATE;
  IF st = 'CANCELLED' THEN RAISE EXCEPTION 'OBLIGATION_CANCELLED'; END IF;
  IF btrim(NEW.reason) = '' THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT total + coalesce(sum(delta),0) + NEW.delta INTO total FROM obligation_adjustments WHERE obligation_id = NEW.obligation_id;
  IF total < 0 THEN RAISE EXCEPTION 'AMOUNT_BELOW_ZERO'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER adjustment_guard BEFORE INSERT ON obligation_adjustments FOR EACH ROW EXECUTE FUNCTION gb_adjustment_guard();
--> statement-breakpoint
CREATE FUNCTION gb_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p payments; o obligations; used numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'ALLOCATION_LOCKED: remove it and add a new one'; END IF;
  SELECT * INTO p FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT * INTO o FROM obligations WHERE id = NEW.obligation_id FOR UPDATE;
  IF p.status NOT IN ('PENDING','CONFIRMED') THEN RAISE EXCEPTION 'ALLOCATION_CLOSED_PAYMENT'; END IF;
  IF p.currency <> o.currency THEN RAISE EXCEPTION 'CURRENCY_MISMATCH'; END IF;
  IF p.party_type <> o.party_type OR p.party_id IS DISTINCT FROM o.party_id THEN RAISE EXCEPTION 'PARTY_MISMATCH'; END IF;
  IF (p.kind = 'PAYMENT' AND p.direction <> o.direction) OR (p.kind = 'REFUND' AND p.direction = o.direction) THEN RAISE EXCEPTION 'DIRECTION_MISMATCH'; END IF;
  SELECT coalesce(sum(amount),0) INTO used FROM allocations WHERE payment_id = NEW.payment_id;
  IF used + NEW.amount > p.amount THEN RAISE EXCEPTION 'OVER_ALLOCATED: more than the payment'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER allocation_guard BEFORE INSERT OR UPDATE ON allocations FOR EACH ROW EXECUTE FUNCTION gb_allocation_guard();
--> statement-breakpoint
CREATE FUNCTION gb_price_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - 'ended_at' IS DISTINCT FROM to_jsonb(OLD) - 'ended_at' OR OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'PRICE_HISTORY_LOCKED: add a new price instead';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER price_guard BEFORE UPDATE ON price_terms FOR EACH ROW EXECUTE FUNCTION gb_price_guard();
--> statement-breakpoint
CREATE FUNCTION gb_invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN RETURN NEW; END IF;
  IF to_jsonb(NEW) - ARRAY['status','cancelled_at','cancel_reason'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['status','cancelled_at','cancel_reason']
     OR NOT (OLD.status = NEW.status OR (OLD.status = 'ISSUED' AND NEW.status = 'CANCELLED')) THEN
    RAISE EXCEPTION 'INVOICE_LOCKED: an issued invoice is cancelled or credited, never edited';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER invoice_guard BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION gb_invoice_guard();
--> statement-breakpoint
CREATE FUNCTION gb_invoice_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM invoices WHERE id = coalesce(NEW.invoice_id, OLD.invoice_id);
  IF st <> 'DRAFT' THEN RAISE EXCEPTION 'INVOICE_LOCKED: lines of an issued invoice'; END IF;
  RETURN coalesce(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER invoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION gb_invoice_line_guard();
--> statement-breakpoint
CREATE FUNCTION gb_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.storage_key, NEW.sha256, NEW.size, NEW.mime) IS DISTINCT FROM (OLD.storage_key, OLD.sha256, OLD.size, OLD.mime) THEN
    RAISE EXCEPTION 'FILE_LOCKED: upload a new file instead';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER document_guard BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION gb_document_guard();
--> statement-breakpoint
-- Every balance in the CRM comes from this one view.
CREATE VIEW v_obligations AS
SELECT o.*,
  o.agreed_amount + coalesce(a.delta, 0) AS amount,
  coalesce(s.settled, 0) AS settled,
  coalesce(s.pending, 0) AS pending,
  o.agreed_amount + coalesce(a.delta, 0) - coalesce(s.settled, 0) AS balance,
  CASE
    WHEN o.status = 'CANCELLED' AND coalesce(s.settled, 0) = 0 THEN 'CANCELLED'
    WHEN o.agreed_amount + coalesce(a.delta, 0) - coalesce(s.settled, 0) < 0 THEN 'OVERPAID'
    WHEN o.mode = 'FREE' THEN 'FREE'
    WHEN o.agreed_amount + coalesce(a.delta, 0) - coalesce(s.settled, 0) = 0 THEN 'PAID'
    WHEN coalesce(s.settled, 0) = 0 THEN 'UNPAID'
    ELSE 'PARTIAL'
  END AS pay_status
FROM obligations o
LEFT JOIN LATERAL (SELECT sum(delta) AS delta FROM obligation_adjustments x WHERE x.obligation_id = o.id) a ON true
LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN p.status = 'CONFIRMED' THEN CASE p.kind WHEN 'PAYMENT' THEN l.amount ELSE -l.amount END ELSE 0 END) AS settled,
         sum(CASE WHEN p.status = 'PENDING' THEN CASE p.kind WHEN 'PAYMENT' THEN l.amount ELSE -l.amount END ELSE 0 END) AS pending
  FROM allocations l JOIN payments p ON p.id = l.payment_id WHERE l.obligation_id = o.id
) s ON true;
--> statement-breakpoint
CREATE VIEW v_payments AS
SELECT p.*, coalesce(l.allocated, 0) AS allocated, p.amount - coalesce(l.allocated, 0) AS unallocated
FROM payments p LEFT JOIN LATERAL (SELECT sum(amount) AS allocated FROM allocations x WHERE x.payment_id = p.id) l ON true;
--> statement-breakpoint
-- Double-entry journal, derived (never typed, never stored twice). Debits always equal credits.
CREATE VIEW v_ledger AS
WITH accrual AS (
  SELECT o.id AS source_id, 'OBLIGATION'::text AS source, o.recognised_on AS day, o.agreed_amount AS amount, o.* FROM obligations o WHERE o.recognised_on IS NOT NULL AND o.agreed_amount <> 0
), adj AS (
  SELECT j.id AS adj_id, greatest(j.effective_on, o.recognised_on) AS day, j.delta, o.* FROM obligation_adjustments j JOIN obligations o ON o.id = j.obligation_id WHERE o.recognised_on IS NOT NULL AND j.delta <> 0
)
SELECT source_id, source, ref, day, currency, direction, category, party_type, party_id, candidate_id, application_id,
       CASE direction WHEN 'IN' THEN 'RECEIVABLE' ELSE category END AS debit_account, CASE direction WHEN 'IN' THEN category ELSE 'PAYABLE' END AS credit_account, amount
FROM accrual
UNION ALL
SELECT adj_id, 'ADJUSTMENT', ref, day, currency, direction, category, party_type, party_id, candidate_id, application_id,
       CASE direction WHEN 'IN' THEN 'RECEIVABLE' ELSE category END, CASE direction WHEN 'IN' THEN category ELSE 'PAYABLE' END, delta
FROM adj
UNION ALL
SELECT id, 'PAYMENT', number, paid_on, currency, direction, NULL, party_type, party_id, NULL, NULL,
       CASE direction WHEN 'IN' THEN 'CASH' WHEN 'OUT' THEN CASE kind WHEN 'PAYMENT' THEN 'PAYABLE' ELSE 'RECEIVABLE' END END,
       CASE direction WHEN 'OUT' THEN 'CASH' WHEN 'IN' THEN CASE kind WHEN 'PAYMENT' THEN 'RECEIVABLE' ELSE 'PAYABLE' END END, amount
FROM payments WHERE status = 'CONFIRMED';
