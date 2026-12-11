CREATE TABLE npay_app.mobile_preferences (
  account_id uuid PRIMARY KEY REFERENCES npay_app.accounts ON DELETE RESTRICT,
  language text NOT NULL CHECK(language IN ('en','ar')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE npay_app.mobile_kyc_key (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  key_id text NOT NULL CHECK(key_id ~ '^[a-f0-9]{64}$')
);
