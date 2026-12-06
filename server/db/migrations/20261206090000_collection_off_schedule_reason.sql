ALTER TABLE delivery_collections
  ADD COLUMN off_schedule_reason text
    CONSTRAINT delivery_collections_off_schedule_reason_text
    CHECK (off_schedule_reason IS NULL OR char_length(btrim(off_schedule_reason)) BETWEEN 1 AND 500);
