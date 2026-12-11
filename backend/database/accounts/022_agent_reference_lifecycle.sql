-- A non-secret identifier lets an administrator replace or revoke the exact issuance reviewed.
ALTER TABLE npay_app.agent_access_codes
  ADD COLUMN issuance_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN revoked_at timestamptz,
  ADD CONSTRAINT agent_access_single_terminal_state CHECK (used_at IS NULL OR revoked_at IS NULL);
