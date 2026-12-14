CREATE TABLE npay_app.synthetic_wallet_quotes (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES npay_app.accounts(id),
  customer_id uuid NOT NULL,
  beneficiary_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  route text NOT NULL CHECK (route IN ('PHP_GCASH','BDT_BKASH')),
  send_minor bigint NOT NULL CHECK (send_minor BETWEEN 1 AND 999999999999),
  fee_minor bigint NOT NULL CHECK (fee_minor >= 0),
  receive_minor numeric NOT NULL CHECK (receive_minor > 0),
  rate_id uuid NOT NULL REFERENCES npay_app.agent_exchange_rates(id),
  rate numeric NOT NULL CHECK (rate > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  stage text NOT NULL DEFAULT 'QUOTED' CHECK (stage IN ('QUOTED','CONSENT_SIMULATED','PAYMENT_SIMULATED','SIMULATION_COMPLETE'))
);
CREATE INDEX synthetic_wallet_quotes_account_time ON npay_app.synthetic_wallet_quotes(account_id,created_at DESC);
