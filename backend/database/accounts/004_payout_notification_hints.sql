CREATE TABLE npay_app.payout_notification_hints (
  check_id uuid PRIMARY KEY REFERENCES npay_app.payout_checks(id) ON DELETE RESTRICT,
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.payout_notification_hints
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.payout_notification_hints FROM PUBLIC;
