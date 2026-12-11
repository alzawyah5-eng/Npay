CREATE TABLE npay_app.customer_phone_challenges (
  account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  phone_digest bytea NOT NULL CHECK(octet_length(phone_digest)=32),
  code_digest bytea NOT NULL CHECK(octet_length(code_digest)=32),
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  verified_at timestamptz,
  PRIMARY KEY(account_id,request_id)
);
