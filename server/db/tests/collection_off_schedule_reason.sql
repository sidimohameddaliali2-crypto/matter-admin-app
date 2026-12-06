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
  VALUES ('f3f3f3f3f3f3f3f3f3f3f3f3', 'CUST-000000102', 'legacy');
INSERT INTO deliveries (id, customer_id, customer_code, customer_name, service_date, scheduled_time, company, address, status, type, task_type)
  VALUES ('f4f4f4f4f4f4f4f4f4f4f4f4', 'f3f3f3f3f3f3f3f3f3f3f3f3', 'CUST-000000102', 'Synthetic', '2026-12-06',
          '2026-12-06 00:00+04', 'Matter', 'Synthetic address', 'pending', 'Collection', 'Bag Collection');

INSERT INTO delivery_collections (delivery_id, off_schedule_reason)
  VALUES ('f4f4f4f4f4f4f4f4f4f4f4f4', 'Synthetic emergency pickup');
UPDATE delivery_collections SET off_schedule_reason = NULL WHERE delivery_id = 'f4f4f4f4f4f4f4f4f4f4f4f4';

SELECT pg_temp.expect_error($$UPDATE delivery_collections SET off_schedule_reason = '   ' WHERE delivery_id = 'f4f4f4f4f4f4f4f4f4f4f4f4'$$,
  'an extra-day reason is not blank');
SELECT pg_temp.expect_error($$UPDATE delivery_collections SET off_schedule_reason = repeat('x', 501) WHERE delivery_id = 'f4f4f4f4f4f4f4f4f4f4f4f4'$$,
  'an extra-day reason is at most 500 characters');

ROLLBACK;
