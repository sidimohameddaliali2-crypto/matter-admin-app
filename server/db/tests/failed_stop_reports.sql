\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.expect_error(sql text, rule text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RAISE EXCEPTION 'RULE NOT ENFORCED: %', rule;
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'RULE NOT ENFORCED%' THEN RAISE; END IF;
WHEN integrity_constraint_violation OR check_violation OR foreign_key_violation
  OR unique_violation OR not_null_violation THEN
  NULL;
END $$;

INSERT INTO customers (id, customer_code, identity_source)
  VALUES ('f1f1f1f1f1f1f1f1f1f1f1f1', 'CUST-000000101', 'legacy');
INSERT INTO deliveries (id, customer_id, customer_code, customer_name, service_date, scheduled_time, company, address, status)
  VALUES ('f2f2f2f2f2f2f2f2f2f2f2f2', 'f1f1f1f1f1f1f1f1f1f1f1f1', 'CUST-000000101', 'Synthetic', '2026-12-05',
          '2026-12-05 03:00+04', 'Matter', 'Synthetic address', 'cancelled');

INSERT INTO delivery_evidence (delivery_id, failed_stop_reason, failed_stop_note, failed_stop_reported_at)
  VALUES ('f2f2f2f2f2f2f2f2f2f2f2f2', 'kitchen', 'Synthetic note', '2026-12-05 03:30+04');
UPDATE deliveries SET status = 'delivered' WHERE id = 'f2f2f2f2f2f2f2f2f2f2f2f2';
DO $$ BEGIN
  IF (SELECT failed_stop_reason FROM delivery_evidence WHERE delivery_id = 'f2f2f2f2f2f2f2f2f2f2f2f2') IS DISTINCT FROM 'kitchen' THEN
    RAISE EXCEPTION 'RULE NOT ENFORCED: the last failed-stop report survives a later delivery';
  END IF;
END $$;

SELECT pg_temp.expect_error($$UPDATE delivery_evidence SET failed_stop_reason = 'flat-tyre' WHERE delivery_id = 'f2f2f2f2f2f2f2f2f2f2f2f2'$$,
  'a failed-stop reason is one of the driver app reasons');
SELECT pg_temp.expect_error($$UPDATE delivery_evidence SET failed_stop_note = repeat('x', 1001) WHERE delivery_id = 'f2f2f2f2f2f2f2f2f2f2f2f2'$$,
  'a failed-stop note is at most 1,000 characters');
SELECT pg_temp.expect_error($$UPDATE delivery_evidence SET failed_stop_reported_at = NULL WHERE delivery_id = 'f2f2f2f2f2f2f2f2f2f2f2f2'$$,
  'a failed-stop report records when it was made');
SELECT pg_temp.expect_error($$UPDATE delivery_evidence SET failed_stop_reason = NULL, failed_stop_reported_at = NULL WHERE delivery_id = 'f2f2f2f2f2f2f2f2f2f2f2f2'$$,
  'a note without a reason is not a failed-stop report');

ROLLBACK;
