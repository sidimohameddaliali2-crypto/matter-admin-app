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

INSERT INTO users (id, email, password_hash, role)
  VALUES ('ffffffffffffffffffffffff', 'ops@example.test', 'x', 'admin');

SELECT pg_temp.expect_error($$INSERT INTO customers (customer_code, identity_source) VALUES ('CUST-', 'manual')$$,
  'a bare CUST- prefix is not a customer code');
SELECT pg_temp.expect_error($$INSERT INTO customers (customer_code, identity_source) VALUES (' cust- ', 'manual')$$,
  'a bare CUST- prefix is not a customer code in any case or spacing');
INSERT INTO customers (customer_code, identity_source) VALUES ('CUST-000000077', 'legacy');

INSERT INTO data_exceptions (kind, entity_type, entity_ref, reason)
  VALUES ('shared_customer_code', 'customer', 'CUST-', '22 people share one code');
SELECT pg_temp.expect_error($$INSERT INTO data_exceptions (kind, entity_type, entity_ref, reason)
  VALUES ('shared_customer_code', 'customer', 'CUST-', 'duplicate')$$,
  'one open exception per problem');
SELECT pg_temp.expect_error($$INSERT INTO data_exceptions (kind, entity_type, entity_ref, reason)
  VALUES ('bad_customer_code', 'customer', 'x', ' ')$$,
  'an exception says why it exists');
SELECT pg_temp.expect_error($$UPDATE data_exceptions SET status = 'resolved', resolved_at = now()$$,
  'a closed exception names who closed it and how');
SELECT pg_temp.expect_error($$UPDATE data_exceptions SET status = 'resolved', resolved_by = 'ffffffffffffffffffffffff', resolution = 'split'$$,
  'a closed exception records when');
SELECT pg_temp.expect_error($$UPDATE data_exceptions SET status = 'accepted', resolved_by = 'ffffffffffffffffffffffff', resolved_at = now()$$,
  'a closed exception says how it was closed');
UPDATE data_exceptions SET status = 'resolved', resolved_by = 'ffffffffffffffffffffffff',
  resolution = 'split into own customers', resolved_at = now();
INSERT INTO data_exceptions (kind, entity_type, entity_ref, reason)
  VALUES ('shared_customer_code', 'customer', 'CUST-', 'reopened after a new delivery');
SELECT pg_temp.expect_error($$DELETE FROM data_exceptions$$, 'exceptions are kept, never deleted');
SELECT pg_temp.expect_error($$TRUNCATE data_exceptions$$, 'exceptions are kept, never deleted');

ROLLBACK;
\echo 'data exceptions: all checks passed'
