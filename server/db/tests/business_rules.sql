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

INSERT INTO customers (id, customer_code, matter_user_id)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', '1010'),
         ('bbbbbbbbbbbbbbbbbbbbbbbb', 'CUST-000000002', '2020');
INSERT INTO customers (id, customer_code, identity_source)
  VALUES ('cccccccccccccccccccccccc', 'CUST-000000003', 'legacy');
INSERT INTO subscriptions (id, customer_id, matter_subscription_id, matter_user_id, status, plan_name, start_date)
  VALUES ('dddddddddddddddddddddddd', 'aaaaaaaaaaaaaaaaaaaaaaaa', '55', '1010', 'active', 'Standard', '2026-12-01');
INSERT INTO deliveries (id, customer_id, customer_code, customer_name, matter_user_id, matter_subscription_id,
                        service_date, scheduled_time, company, address, status)
  VALUES ('eeeeeeeeeeeeeeeeeeeeeeee', 'aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', '1010', '55',
          '2026-12-02', '2026-12-02 08:00+04', 'Matter', 'Synthetic address', 'delivered');

SELECT pg_temp.expect_error($$INSERT INTO customers (customer_code) VALUES ('CUST-000000009')$$,
  'a customer from the upstream platform must carry its user id');
SELECT pg_temp.expect_error($$INSERT INTO customers (customer_code, matter_user_id) VALUES ('CUST-000000010', '1010')$$,
  'one upstream user id belongs to one customer');
SELECT pg_temp.expect_error($$DELETE FROM customers WHERE id = 'cccccccccccccccccccccccc'$$,
  'customers are archived, never deleted');
SELECT pg_temp.expect_error($$DELETE FROM deliveries WHERE id = 'eeeeeeeeeeeeeeeeeeeeeeee'$$,
  'deliveries are archived, never deleted');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_code, customer_name, scheduled_time, company, address)
  VALUES ('CUST-404', 'Nobody', now(), 'Matter', 'x')$$,
  'every Matter delivery belongs to a known customer');
SELECT pg_temp.expect_error($$INSERT INTO subscriptions (customer_id, matter_subscription_id, matter_user_id, status, plan_name, start_date)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', '56', '2020', 'active', 'Keto', '2026-12-01')$$,
  'a subscription belongs to the customer whose upstream user id it carries');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_id, customer_code, customer_name, matter_user_id, scheduled_time, company, address)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', '2020', now(), 'Matter', 'x')$$,
  'a delivery''s upstream user must be its customer''s');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_id, customer_code, customer_name, matter_subscription_id, service_date, scheduled_time, company, address)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', '55', '2026-12-02', now(), 'Matter', 'x')$$,
  'one delivery per subscription, day and slot');
SELECT pg_temp.expect_error($$UPDATE deliveries SET service_date = '2026-12-03' WHERE id = 'eeeeeeeeeeeeeeeeeeeeeeee'$$,
  'a delivered job keeps its subscription and service date');
SELECT pg_temp.expect_error($$UPDATE subscriptions SET status = 'terminated' WHERE id = 'dddddddddddddddddddddddd'$$,
  'termination needs a termination time');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_id, customer_code, customer_name, matter_subscription_id, service_date, scheduled_time, company, address)
  VALUES ('bbbbbbbbbbbbbbbbbbbbbbbb', 'CUST-000000002', 'Test', '55', '2026-12-04', now(), 'Matter', 'x')$$,
  'a delivery uses a subscription of its own customer');
INSERT INTO weekly_menus (id, title, start_date, end_date, selection_deadlines)
  VALUES ('ffffffffffffffffffffffff', 'Synthetic week', '2026-12-07', '2026-12-13', '{}');
SELECT pg_temp.expect_error($$INSERT INTO menu_selections (weekly_menu_id, customer_id, email, matter_subscription_id)
  VALUES ('ffffffffffffffffffffffff', 'bbbbbbbbbbbbbbbbbbbbbbbb', 'x@example.test', '55')$$,
  'a meal selection uses a subscription of its own customer');
INSERT INTO subscriptions (customer_id, source, status, plan_name, start_date)
  VALUES ('cccccccccccccccccccccccc', 'manual', 'active', 'Manual plan', '2026-12-01');
SELECT pg_temp.expect_error($$TRUNCATE deliveries CASCADE$$,
  'deliveries cannot be emptied with TRUNCATE');
SELECT pg_temp.expect_error($$TRUNCATE bag_deposit_ledger$$,
  'the deposit ledger cannot be emptied with TRUNCATE');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_code, customer_name, scheduled_time, company, address)
  VALUES ('CUST-404', 'Nobody', now(), 'matter', 'x')$$,
  'a Matter delivery needs a customer whatever the company spelling');
UPDATE deliveries SET archived_at = now() WHERE id = 'eeeeeeeeeeeeeeeeeeeeeeee';
INSERT INTO deliveries (id, customer_id, customer_code, customer_name, scheduled_time, company, address, matter_import_key)
  VALUES ('abababababababababababab', 'aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', now(), 'Matter', 'x', 'synthetic-import-1');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_id, customer_code, customer_name, scheduled_time, company, address, matter_import_key)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', now(), 'Matter', 'x', 'synthetic-import-1')$$,
  'an import key is used once among live deliveries');
UPDATE deliveries SET archived_at = now() WHERE id = 'abababababababababababab';
INSERT INTO deliveries (customer_id, customer_code, customer_name, scheduled_time, company, address, matter_import_key)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', now(), 'Matter', 'x', 'synthetic-import-1');
INSERT INTO deliveries (customer_id, customer_code, customer_name, matter_user_id, matter_subscription_id, service_date, scheduled_time, company, address)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', '1010', '55', '2026-12-02', now(), 'Matter', 'x');
INSERT INTO deliveries (customer_id, customer_code, customer_name, type, task_type, scheduled_time, company, address)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', 'Collection', 'Bag Collection', now(), 'Matter', 'x');
SELECT pg_temp.expect_error($$INSERT INTO deliveries (customer_id, customer_code, customer_name, type, task_type, scheduled_time, company, address)
  VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'CUST-000000001', 'Test', 'Delivery', 'Bag Collection', now(), 'Matter', 'x')$$,
  'a plain delivery has no task type');
SELECT pg_temp.expect_error($$INSERT INTO bag_deposit_ledger (customer_id, kind, amount) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'refund', 155)$$,
  'refunds are negative ledger rows');

INSERT INTO subscription_events (subscription_id, kind, phase, source)
  VALUES ('dddddddddddddddddddddddd', 'pause', 'requested', 'staff');
SELECT pg_temp.expect_error($$UPDATE subscription_events SET phase = 'effective'$$,
  'subscription history is append-only');

UPDATE customers SET matter_user_id = '1011' WHERE id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
DO $$ BEGIN
  IF (SELECT matter_user_id FROM subscriptions WHERE id = 'dddddddddddddddddddddddd') <> '1011'
     OR (SELECT matter_user_id FROM deliveries WHERE id = 'eeeeeeeeeeeeeeeeeeeeeeee') <> '1011' THEN
    RAISE EXCEPTION 'RULE NOT ENFORCED: a corrected upstream user id updates linked rows';
  END IF;
END $$;

ROLLBACK;
\echo 'business rules: all checks passed'
