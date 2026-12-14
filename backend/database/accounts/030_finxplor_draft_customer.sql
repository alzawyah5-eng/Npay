-- Existing sandbox fixture drafts have no registered customer.
ALTER TABLE npay_app.finxplor_sandbox_drafts
  ADD COLUMN customer_id uuid,
  ADD CHECK (customer_id IS NULL OR (sender_fixture IS NULL AND recipient_fixture IS NULL));
