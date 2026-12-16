-- 0005 dropped two checks from the payment guard (advances given back, refund link). This puts them back and keeps the payment type locked.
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
