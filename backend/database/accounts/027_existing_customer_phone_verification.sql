-- Link an SMS challenge to an already approved customer when verification is
-- completed from the transfer readiness screen. The phone itself stays in the
-- existing encrypted registration/contact records.
ALTER TABLE npay_app.customer_phone_challenges
  ADD COLUMN customer_id uuid;

CREATE INDEX customer_phone_challenges_customer_recent_idx
  ON npay_app.customer_phone_challenges(account_id,customer_id,sent_at DESC)
  WHERE customer_id IS NOT NULL;
