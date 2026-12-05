CREATE SCHEMA IF NOT EXISTS mongo_raw;

CREATE OR REPLACE FUNCTION mongo_raw.oid(v jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(v) = 'object' AND v->>'$oid' ~ '^[0-9a-f]{24}$' THEN v->>'$oid'
    WHEN jsonb_typeof(v) = 'string' AND v#>>'{}' ~ '^[0-9a-f]{24}$' THEN v#>>'{}'
  END
$$;

CREATE OR REPLACE FUNCTION mongo_raw.ts(v jsonb) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(v) <> 'object' OR NOT v ? '$date' THEN NULL
    WHEN jsonb_typeof(v->'$date') = 'object' THEN to_timestamp((v->'$date'->>'$numberLong')::numeric / 1000)
    WHEN jsonb_typeof(v->'$date') = 'number' THEN to_timestamp((v->>'$date')::numeric / 1000)
    WHEN jsonb_typeof(v->'$date') = 'string' THEN (v->>'$date')::timestamptz
  END
$$;

CREATE OR REPLACE FUNCTION mongo_raw.day(v jsonb) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (mongo_raw.ts(v) AT TIME ZONE 'Asia/Dubai')::date
$$;

CREATE OR REPLACE FUNCTION mongo_raw.num(v jsonb) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN jsonb_typeof(v) = 'number' THEN (v#>>'{}')::numeric
    WHEN jsonb_typeof(v) = 'object' THEN
      CASE WHEN coalesce(v->>'$numberInt', v->>'$numberLong', v->>'$numberDouble', v->>'$numberDecimal')
                IN ('NaN', 'Infinity', '-Infinity') THEN NULL
           ELSE coalesce(v->>'$numberInt', v->>'$numberLong', v->>'$numberDouble', v->>'$numberDecimal')::numeric END
    WHEN jsonb_typeof(v) = 'string' AND btrim(v#>>'{}') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(v#>>'{}')::numeric
  END
$$;

CREATE OR REPLACE FUNCTION mongo_raw.txt(v jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'string' THEN nullif(btrim(v#>>'{}'), '') END
$$;

CREATE OR REPLACE FUNCTION mongo_raw.bool(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'boolean' THEN (v#>>'{}')::boolean END
$$;

CREATE OR REPLACE FUNCTION mongo_raw.plain(v jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  result jsonb;
BEGIN
  IF jsonb_typeof(v) = 'array' THEN
    SELECT coalesce(jsonb_agg(mongo_raw.plain(e.value) ORDER BY e.ord), '[]'::jsonb) INTO result
    FROM jsonb_array_elements(v) WITH ORDINALITY AS e(value, ord);
    RETURN result;
  END IF;
  IF jsonb_typeof(v) <> 'object' THEN
    RETURN v;
  END IF;
  IF v ? '$oid' AND (SELECT count(*) FROM jsonb_object_keys(v)) = 1 THEN
    RETURN to_jsonb(v->>'$oid');
  END IF;
  IF v ? '$date' AND (SELECT count(*) FROM jsonb_object_keys(v)) = 1 THEN
    RETURN to_jsonb(to_char(mongo_raw.ts(v) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(v)) = 1
     AND (v ? '$numberInt' OR v ? '$numberLong' OR v ? '$numberDouble' OR v ? '$numberDecimal') THEN
    RETURN to_jsonb(mongo_raw.num(v));
  END IF;
  SELECT coalesce(jsonb_object_agg(e.key, mongo_raw.plain(e.value)), '{}'::jsonb) INTO result
  FROM jsonb_each(v) AS e;
  RETURN result;
END
$$;
