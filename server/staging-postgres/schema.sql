-- Applied explicitly by doadmin, only after the migration runner verifies matter_staging.
CREATE TABLE driver_staging_schema (
  version integer PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE driver_staging_users (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{24}$'), email text NOT NULL UNIQUE CHECK (email=lower(email)),
  password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('driver','admin','super_admin','dispatcher','manager','store_keeper')),
  profile jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(profile)='object'), active boolean NOT NULL DEFAULT true, session_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE driver_staging_deliveries (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{24}$'), driver_id text REFERENCES driver_staging_users(id),
  status text NOT NULL CHECK (status IN ('pending','assigned','on_route','picked_up','delivered','completed','collected','failed')),
  scheduled_at timestamptz NOT NULL, document jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(document)='object' AND document ? '_id' AND document ? 'status' AND document->>'_id'=id AND document->>'status'=status)
);
CREATE INDEX driver_staging_assigned_date ON driver_staging_deliveries(driver_id,scheduled_at,id);
CREATE TABLE driver_staging_bags (
  code text PRIMARY KEY CHECK (code ~ '^BAG-[A-Z]?[0-9]{4,}$' AND code ~ '[1-9]'),
  id text NOT NULL UNIQUE CHECK (id ~ '^[a-f0-9]{24}$'), version bigint NOT NULL DEFAULT 0 CHECK (version>=0),
  document jsonb NOT NULL, CHECK (document->>'bagId'=code)
);
CREATE TABLE driver_staging_uploads (
  id uuid PRIMARY KEY, actor_id text NOT NULL REFERENCES driver_staging_users(id),
  capture_key text NOT NULL,
  sha256 text NOT NULL CHECK (length(sha256)=64), bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 10485760),
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  delivery_id text REFERENCES driver_staging_deliveries(id), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(actor_id,capture_key)
);
CREATE TABLE driver_staging_reviews (
  subject_key text PRIMARY KEY, actor_id text NOT NULL REFERENCES driver_staging_users(id),
  delivery_id text REFERENCES driver_staging_deliveries(id), bag_code text NOT NULL, document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE driver_staging_actions (
  actor_id text NOT NULL REFERENCES driver_staging_users(id), event_id text NOT NULL,
  payload_hash text NOT NULL, response jsonb NOT NULL, PRIMARY KEY(actor_id,event_id)
);
CREATE TABLE driver_staging_events (
  actor_id text NOT NULL REFERENCES driver_staging_users(id), event_id text NOT NULL,
  payload_hash text NOT NULL, original_event jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_id,event_id)
);
CREATE TABLE driver_staging_photos (
  actor_id text NOT NULL, photo_id text NOT NULL, event_id text NOT NULL,
  delivery_id text NOT NULL REFERENCES driver_staging_deliveries(id), ledger_hash text NOT NULL,
  md5 text NOT NULL, sha256 text NOT NULL, bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 750000),
  recorded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor_id,photo_id),
  FOREIGN KEY(actor_id,event_id) REFERENCES driver_staging_events(actor_id,event_id)
);
CREATE FUNCTION driver_staging_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Original staging evidence is immutable'; END;
$$;
CREATE TRIGGER driver_staging_event_immutable BEFORE UPDATE OR DELETE ON driver_staging_events
  FOR EACH ROW EXECUTE FUNCTION driver_staging_immutable();
CREATE TRIGGER driver_staging_photo_immutable BEFORE UPDATE OR DELETE ON driver_staging_photos
  FOR EACH ROW EXECUTE FUNCTION driver_staging_immutable();
CREATE TRIGGER driver_staging_review_immutable BEFORE UPDATE OR DELETE ON driver_staging_reviews
  FOR EACH ROW EXECUTE FUNCTION driver_staging_immutable();
CREATE TRIGGER driver_staging_action_immutable BEFORE UPDATE OR DELETE ON driver_staging_actions
  FOR EACH ROW EXECUTE FUNCTION driver_staging_immutable();
CREATE FUNCTION driver_staging_upload_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Original photo is immutable'; END IF;
  IF ROW(NEW.id,NEW.actor_id,NEW.capture_key,NEW.sha256,NEW.bytes,NEW.mime,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.actor_id,OLD.capture_key,OLD.sha256,OLD.bytes,OLD.mime,OLD.created_at)
    OR (OLD.delivery_id IS NOT NULL AND NEW.delivery_id IS DISTINCT FROM OLD.delivery_id) THEN
    RAISE EXCEPTION 'Original photo binding is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER driver_staging_upload_guard BEFORE UPDATE OR DELETE ON driver_staging_uploads
  FOR EACH ROW EXECUTE FUNCTION driver_staging_upload_immutable();
-- Explicit privileges override broad defaults for evidence ledgers.
REVOKE ALL ON driver_staging_schema FROM PUBLIC, matter_staging_app;
GRANT SELECT ON driver_staging_schema TO matter_staging_app;
GRANT USAGE ON SCHEMA public TO matter_staging_app;
GRANT SELECT, INSERT, UPDATE ON driver_staging_users, driver_staging_deliveries, driver_staging_bags, driver_staging_uploads TO matter_staging_app;
REVOKE ALL ON driver_staging_events,driver_staging_photos,driver_staging_reviews,driver_staging_actions FROM PUBLIC,matter_staging_app;
GRANT SELECT, INSERT ON driver_staging_events,driver_staging_photos,driver_staging_reviews,driver_staging_actions TO matter_staging_app;
