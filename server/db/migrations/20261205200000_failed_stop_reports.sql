ALTER TABLE delivery_evidence
  ADD COLUMN failed_stop_reason      text CHECK (failed_stop_reason IN ('kitchen','location','other')),
  ADD COLUMN failed_stop_note        text CHECK (char_length(failed_stop_note) <= 1000),
  ADD COLUMN failed_stop_reported_at timestamptz,
  ADD COLUMN failed_stop_reported_by object_id REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT delivery_evidence_failed_stop_complete
    CHECK ((failed_stop_reason IS NULL) = (failed_stop_reported_at IS NULL)
       AND (failed_stop_reason IS NOT NULL OR (failed_stop_note IS NULL AND failed_stop_reported_by IS NULL)));
