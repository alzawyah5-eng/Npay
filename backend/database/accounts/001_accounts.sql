CREATE TABLE npay_app.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL UNIQUE CHECK (role IN ('admin','agent')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  email text NOT NULL UNIQUE CHECK (email=lower(email)),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE npay_app.sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest)=32),
  account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('admin','mobile')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX account_sessions_by_account ON npay_app.sessions(account_id);
CREATE TABLE npay_app.top_up_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  request_key uuid NOT NULL,
  currency text NOT NULL DEFAULT 'AED' CHECK(currency='AED'),
  amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 999999999999),
  status text NOT NULL DEFAULT 'pending' CHECK(status='pending'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(account_id,request_key)
);
