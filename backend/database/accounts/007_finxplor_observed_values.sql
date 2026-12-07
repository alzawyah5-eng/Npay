-- Preserve negative wallet observations and an explicitly unknown provider expiry.
-- Neither value is an authorized spending limit or a rate commitment.
ALTER TABLE npay_app.finxplor_wallet_snapshots
  DROP CONSTRAINT finxplor_wallet_snapshots_balance_minor_check,
  DROP CONSTRAINT finxplor_wallet_snapshots_available_minor_check;
ALTER TABLE npay_app.finxplor_rate_observations ALTER COLUMN valid_until DROP NOT NULL;
CREATE TABLE npay_app.finxplor_mock_exceptions (
  attempt_id uuid PRIMARY KEY,account_id uuid NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL CHECK(reason IN ('UNREADABLE_ACK','REFERENCE_CONFLICT','OUTCOME_UNKNOWN')),
  evidence_digest bytea CHECK(octet_length(evidence_digest)=32),
  FOREIGN KEY(account_id,attempt_id) REFERENCES npay_app.finxplor_mock_attempts(account_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay_app.finxplor_mock_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_mock_exceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY finxplor_scope ON npay_app.finxplor_mock_exceptions TO npay_accounts
  USING(account_id::text=current_setting('npay.finxplor_account',true))
  WITH CHECK(account_id::text=current_setting('npay.finxplor_account',true));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_mock_exceptions
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.finxplor_mock_exceptions FROM PUBLIC;
