CREATE TABLE npay_app.agent_authenticator (
 account_id uuid PRIMARY KEY REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 secret_ciphertext bytea NOT NULL, expires_at timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false,
 last_counter bigint NOT NULL DEFAULT -1
);
CREATE TABLE npay_app.agent_access_codes (
 account_id uuid PRIMARY KEY REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 issued_by uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 digest bytea UNIQUE NOT NULL CHECK(octet_length(digest)=32), purpose text NOT NULL CHECK(purpose IN ('activation','recovery')),
 issued_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE npay_app.agent_recovery_requests (
 account_id uuid PRIMARY KEY REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 requested_at timestamptz NOT NULL DEFAULT now()
);

