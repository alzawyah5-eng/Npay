-- The active account API and its local polling process share the dedicated npay_accounts role.
DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay verification database';
  END IF;
END $$;

CREATE TABLE npay_app.payout_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  member_id text NOT NULL CHECK (member_id ~ '^[1-9][0-9]{0,18}$'),
  request_no text NOT NULL CHECK (request_no ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$'),
  order_no text NOT NULL CHECK (order_no ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$'),
  route text NOT NULL CHECK (route IN ('PHP_GCASH','BDT_BKASH')),
  policy_digest text NOT NULL CHECK (policy_digest ~ '^[0-9a-f]{64}$'),
  contact_id text NOT NULL CHECK (contact_id ~ '^[1-9][0-9]{0,18}$'),
  wallet_digest text NOT NULL CHECK (wallet_digest ~ '^[0-9a-f]{64}$'),
  funding_currency text NOT NULL CHECK (funding_currency IN ('USD','EUR')),
  receive_currency text NOT NULL CHECK (receive_currency IN ('PHP','BDT')),
  funding_minor bigint NOT NULL CHECK (funding_minor > 0),
  receive_minor bigint NOT NULL CHECK (receive_minor > 0),
  fee_minor bigint NOT NULL CHECK (fee_minor >= 0),
  UNIQUE(member_id,request_no), UNIQUE(member_id,order_no)
);
CREATE TABLE npay_app.payout_check_schedule (
  check_id uuid PRIMARY KEY REFERENCES npay_app.payout_checks(id) ON DELETE RESTRICT,
  next_at timestamptz NOT NULL DEFAULT clock_timestamp(), lease_id uuid
);
CREATE INDEX payout_check_due ON npay_app.payout_check_schedule(next_at,check_id);
CREATE TABLE npay_app.payout_check_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  check_id uuid NOT NULL REFERENCES npay_app.payout_checks(id) ON DELETE RESTRICT,
  lease_id uuid UNIQUE NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  outcome text NOT NULL CHECK (outcome IN ('PENDING','VERIFIED')),
  reason text NOT NULL CHECK (reason ~ '^[A-Z_]{2,64}$'),
  evidence_digest text CHECK (evidence_digest ~ '^[0-9a-f]{64}$'),
  CHECK (outcome <> 'VERIFIED' OR (reason='MATCHED' AND evidence_digest IS NOT NULL))
);
CREATE INDEX payout_check_history ON npay_app.payout_check_events(check_id,id DESC);
CREATE FUNCTION npay_app.reject_verification_change() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$ BEGIN RAISE EXCEPTION 'Immutable Npay verification record'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.payout_checks
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.payout_check_events
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.payout_checks,npay_app.payout_check_schedule,npay_app.payout_check_events FROM PUBLIC;
REVOKE ALL ON FUNCTION npay_app.reject_verification_change() FROM PUBLIC;
