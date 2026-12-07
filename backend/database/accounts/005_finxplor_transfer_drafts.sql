DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay account database';
  END IF;
END $$;

CREATE TABLE npay_app.finxplor_sandbox_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  request_key uuid NOT NULL,
  option_id text NOT NULL CHECK (option_id ~ '^[a-f0-9]{64}$'),
  institution text NOT NULL CHECK (length(institution) BETWEEN 1 AND 256),
  branch text NOT NULL CHECK (length(branch) <= 256),
  delivery_method text NOT NULL,
  source_currency text NOT NULL CHECK (source_currency = 'USD'),
  source_minor bigint NOT NULL CHECK (source_minor BETWEEN 1 AND 999999999999),
  receive_currency text NOT NULL,
  receive_minor bigint NOT NULL CHECK (receive_minor > 0),
  exchange_rate numeric NOT NULL CHECK (exchange_rate > 0 AND exchange_rate < 1e40 AND scale(exchange_rate) <= 18),
  sender_fixture text CHECK (sender_fixture ~ '^TEST-[A-Z0-9][A-Z0-9_-]{0,39}$'),
  recipient_fixture text CHECK (recipient_fixture ~ '^TEST-[A-Z0-9][A-Z0-9_-]{0,39}$'),
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (agent_id, request_key),
  UNIQUE (id, agent_id),
  CHECK ((sender_fixture IS NULL) = (recipient_fixture IS NULL)),
  CHECK ((receive_currency = 'BDT' AND delivery_method = 'COTC')
      OR (receive_currency = 'PKR' AND delivery_method = 'BankAccount')
      OR (receive_currency = 'INR' AND delivery_method IN ('BankAccount','UPI')))
);
CREATE INDEX finxplor_agent_history ON npay_app.finxplor_sandbox_drafts (agent_id, observed_at DESC, id DESC);
CREATE INDEX finxplor_review_history ON npay_app.finxplor_sandbox_drafts (observed_at DESC, id DESC);
CREATE TABLE npay_app.finxplor_sandbox_reviews (
  draft_id uuid PRIMARY KEY,
  agent_id uuid NOT NULL,
  reviewer_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('REVIEWED','DECLINED')),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (draft_id, agent_id) REFERENCES npay_app.finxplor_sandbox_drafts(id,agent_id) ON DELETE RESTRICT,
  CHECK (agent_id <> reviewer_id)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_sandbox_drafts
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_sandbox_reviews
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.finxplor_sandbox_drafts, npay_app.finxplor_sandbox_reviews FROM PUBLIC;
