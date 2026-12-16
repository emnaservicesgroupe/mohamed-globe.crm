ALTER TABLE "payments" ADD COLUMN "is_advance" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_advance_ck CHECK (NOT is_advance OR (direction = 'IN' AND kind = 'PAYMENT'));
--> statement-breakpoint
CREATE FUNCTION gb_payment_advance_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_advance IS DISTINCT FROM OLD.is_advance THEN RAISE EXCEPTION 'PAYMENT_LOCKED'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_advance_lock BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION gb_payment_advance_lock();
--> statement-breakpoint
ALTER TABLE invoices ADD CONSTRAINT invoices_type_ck CHECK (type IN ('INVOICE','CREDIT_NOTE','ADVANCE'));
