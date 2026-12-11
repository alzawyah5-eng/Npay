CREATE TABLE npay_app.mobile_case_profiles (
  account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL, case_id uuid NOT NULL UNIQUE,
  payload_digest bytea NOT NULL CHECK(octet_length(payload_digest)=32),
  profile_ciphertext bytea NOT NULL CHECK(octet_length(profile_ciphertext)>28),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(account_id,request_id)
);
CREATE TRIGGER retained BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.mobile_case_profiles
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
