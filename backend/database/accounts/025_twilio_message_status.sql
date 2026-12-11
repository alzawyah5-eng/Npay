ALTER TABLE npay_app.customer_phone_challenges
  ADD COLUMN twilio_message_sid text,
  ADD COLUMN twilio_status text,
  ADD COLUMN twilio_error_code integer,
  ADD COLUMN twilio_status_checked_at timestamptz,
  ADD CONSTRAINT customer_phone_challenges_twilio_sid_check
    CHECK (twilio_message_sid IS NULL OR twilio_message_sid ~ '^SM[0-9a-fA-F]{32}$'),
  ADD CONSTRAINT customer_phone_challenges_twilio_status_check
    CHECK (twilio_status IS NULL OR twilio_status IN
      ('accepted','scheduled','queued','sending','sent','delivered','undelivered','failed','canceled','read')),
  ADD CONSTRAINT customer_phone_challenges_twilio_error_check
    CHECK (twilio_error_code IS NULL OR twilio_error_code BETWEEN 0 AND 999999);
