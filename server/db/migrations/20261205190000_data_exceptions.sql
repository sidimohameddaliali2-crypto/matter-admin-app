ALTER TABLE customers
  ADD CONSTRAINT customers_code_is_real CHECK (customer_code ~ '\S' AND upper(btrim(customer_code)) <> 'CUST-');

CREATE TABLE data_exceptions (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind                   text NOT NULL CHECK (kind IN
    ('no_upstream_account','ambiguous_upstream_match','shared_customer_code','bad_customer_code','unknown_customer')),
  entity_type            text NOT NULL CHECK (entity_type IN ('customer','delivery','subscription','bag')),
  entity_ref             text NOT NULL CHECK (entity_ref ~ '\S'),
  reason                 text NOT NULL CHECK (reason ~ '\S'),
  details                jsonb NOT NULL DEFAULT '{}',
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','accepted')),
  resolution             text,
  resolved_by            object_id REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at            timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open') = (resolved_at IS NULL)),
  CHECK (status = 'open' OR (resolved_by IS NOT NULL AND resolution IS NOT NULL AND resolution ~ '\S'))
);
CREATE UNIQUE INDEX data_exceptions_one_open_uq ON data_exceptions (kind, entity_type, entity_ref) WHERE status = 'open';
CREATE INDEX data_exceptions_open_idx ON data_exceptions (created_at) WHERE status = 'open';
CREATE TRIGGER data_exceptions_touch BEFORE UPDATE ON data_exceptions
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER data_exceptions_no_delete BEFORE DELETE ON data_exceptions
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER data_exceptions_no_truncate BEFORE TRUNCATE ON data_exceptions
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete();
