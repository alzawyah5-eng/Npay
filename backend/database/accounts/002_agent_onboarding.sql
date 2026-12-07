CREATE TABLE npay_app.agent_onboarding (
  account_id uuid PRIMARY KEY REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  profile_ciphertext bytea NOT NULL,
  key_id text NOT NULL CHECK (length(key_id)=64),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE npay_app.agent_documents (
  account_id uuid NOT NULL REFERENCES npay_app.agent_onboarding(account_id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('idFront','idBack','tradeLicense','agreement')),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 29 AND 2097180),
  PRIMARY KEY (account_id, kind)
);
