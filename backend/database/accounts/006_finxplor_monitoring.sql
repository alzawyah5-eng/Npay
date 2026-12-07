DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN RAISE EXCEPTION 'Unexpected database'; END IF;
END $$;

CREATE TABLE npay_app.finxplor_accounts (
  id uuid PRIMARY KEY, organization text NOT NULL CHECK (organization='npay'),
  environment text NOT NULL UNIQUE CHECK (environment IN ('sandbox','mock'))
);
INSERT INTO npay_app.finxplor_accounts VALUES
 ('9bce915a-7c7c-4d12-b527-5536e4000001','npay','sandbox'),
 ('9bce915a-7c7c-4d12-b527-5536e4000002','npay','mock');
ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN provider_account_id uuid NOT NULL
  DEFAULT '9bce915a-7c7c-4d12-b527-5536e4000001'
  REFERENCES npay_app.finxplor_accounts(id) ON DELETE RESTRICT
  CHECK (provider_account_id='9bce915a-7c7c-4d12-b527-5536e4000001');

CREATE TABLE npay_app.finxplor_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN ('currencies','routes','wallet','rate','history','status')),
  subject text NOT NULL CHECK(length(subject)<=128),
  due_at timestamptz NOT NULL DEFAULT now(),lease uuid, failures integer NOT NULL DEFAULT 0 CHECK(failures>=0),
  last_success timestamptz, polls integer NOT NULL DEFAULT 0 CHECK(polls>=0),
  paused boolean NOT NULL DEFAULT false, checkpoint jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(checkpoint)='object' AND octet_length(checkpoint::text)<=65536),
  UNIQUE(account_id,kind,subject), UNIQUE(account_id,id)
);
CREATE INDEX finxplor_due_jobs ON npay_app.finxplor_jobs(account_id,due_at,id) WHERE NOT paused;
CREATE TABLE npay_app.finxplor_read_slots (
  account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT,
  slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 10),used_at timestamptz NOT NULL,
  PRIMARY KEY(account_id,slot)
);

CREATE TABLE npay_app.finxplor_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT,
  job_id uuid NOT NULL,lease uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  outcome text NOT NULL CHECK(outcome IN ('OBSERVED','ALERT','ERROR')),
  code text NOT NULL CHECK(code ~ '^[A-Z0-9_]{1,64}$'),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  details jsonb NOT NULL CHECK(jsonb_typeof(details)='object' AND octet_length(details::text)<=262144),
  UNIQUE(account_id,id), UNIQUE(job_id,lease),
  FOREIGN KEY(account_id,job_id) REFERENCES npay_app.finxplor_jobs(account_id,id) ON DELETE RESTRICT
);
CREATE INDEX finxplor_observed_job ON npay_app.finxplor_observations(account_id,job_id,recorded_at DESC,id DESC);
CREATE INDEX finxplor_observed_alert ON npay_app.finxplor_observations(account_id,recorded_at DESC) WHERE outcome<>'OBSERVED';
CREATE TABLE npay_app.finxplor_wallet_snapshots (
  observation_id uuid PRIMARY KEY, account_id uuid NOT NULL, currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
  balance_minor bigint NOT NULL CHECK(balance_minor>=0), available_minor bigint NOT NULL CHECK(available_minor>=0),
  daily_minor bigint NOT NULL CHECK(daily_minor>=0), monthly_minor bigint NOT NULL CHECK(monthly_minor>=0),
  transaction_limit_minor bigint CHECK(transaction_limit_minor>=0),
  FOREIGN KEY(account_id,observation_id) REFERENCES npay_app.finxplor_observations(account_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_app.finxplor_rate_observations (
  observation_id uuid PRIMARY KEY, account_id uuid NOT NULL, pair text NOT NULL CHECK(pair ~ '^[A-Z]{3}/[A-Z]{3}$'),
  rate numeric(58,18) NOT NULL CHECK(rate>0), buy numeric(58,18) NOT NULL CHECK(buy>0),
  sell numeric(58,18) NOT NULL CHECK(sell>0), margin numeric(58,18) NOT NULL,
  effective_from timestamptz NOT NULL, valid_until timestamptz NOT NULL CHECK(valid_until>effective_from),
  FOREIGN KEY(account_id,observation_id) REFERENCES npay_app.finxplor_observations(account_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_app.finxplor_mock_capacity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT
    CHECK(account_id='9bce915a-7c7c-4d12-b527-5536e4000002'),currency text NOT NULL CHECK(currency='USD'),
  available_minor bigint NOT NULL CHECK(available_minor>=0),provider_minor bigint NOT NULL CHECK(provider_minor>=0),
  UNIQUE(account_id,id)
);
CREATE TABLE npay_app.finxplor_mock_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT
    CHECK(account_id='9bce915a-7c7c-4d12-b527-5536e4000002'),
  intent uuid NOT NULL, request_key uuid NOT NULL, request_digest bytea NOT NULL CHECK(octet_length(request_digest)=32),
  capacity_id uuid NOT NULL,reserved_minor bigint NOT NULL CHECK(reserved_minor>0),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(account_id,intent), UNIQUE(account_id,request_key), UNIQUE(account_id,id),
  FOREIGN KEY(account_id,capacity_id) REFERENCES npay_app.finxplor_mock_capacity(account_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_app.finxplor_mock_results (
  attempt_id uuid PRIMARY KEY,account_id uuid NOT NULL, received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  transaction_id text NOT NULL,resource_id text NOT NULL,provider_status text NOT NULL,
  source_currency text NOT NULL,receive_currency text NOT NULL,
  principal_minor bigint NOT NULL CHECK(principal_minor>0),fee_minor bigint NOT NULL CHECK(fee_minor>=0),
  total_minor bigint NOT NULL CHECK(total_minor>0),receive_minor bigint NOT NULL CHECK(receive_minor>0),
  rate numeric(58,18) NOT NULL CHECK(rate>0),previous_minor bigint NOT NULL CHECK(previous_minor>=0),current_minor bigint NOT NULL CHECK(current_minor>=0),
  exceptions text[] NOT NULL,UNIQUE(account_id,transaction_id),UNIQUE(account_id,resource_id),
  FOREIGN KEY(account_id,attempt_id) REFERENCES npay_app.finxplor_mock_attempts(account_id,id) ON DELETE RESTRICT
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['finxplor_jobs','finxplor_read_slots','finxplor_observations','finxplor_wallet_snapshots','finxplor_rate_observations','finxplor_mock_capacity','finxplor_mock_attempts','finxplor_mock_results'] LOOP
    EXECUTE format('ALTER TABLE npay_app.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE npay_app.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY finxplor_scope ON npay_app.%I TO npay_accounts USING (account_id::text=current_setting(''npay.finxplor_account'',true)) WITH CHECK (account_id::text=current_setting(''npay.finxplor_account'',true))',t);
    EXECUTE format('REVOKE ALL ON npay_app.%I FROM PUBLIC',t);
    IF t NOT IN ('finxplor_jobs','finxplor_read_slots','finxplor_mock_capacity') THEN
      EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.%I FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change()',t);
    END IF;
  END LOOP;
END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_accounts FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.finxplor_accounts FROM PUBLIC;
