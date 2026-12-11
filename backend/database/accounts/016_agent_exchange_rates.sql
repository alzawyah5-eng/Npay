DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay account database';
  END IF;
END $$;

-- Broadcast indicative prices for the Npay Finxplor sandbox. Every change appends a revision.
CREATE TABLE npay_app.agent_exchange_rates (
  id uuid PRIMARY KEY,
  currency text NOT NULL CHECK (currency IN ('BDT','PKR','INR')),
  revision integer NOT NULL CHECK (revision > 0),
  source text NOT NULL CHECK (source IN ('MANUAL','PROVIDER','WITHDRAWN')),
  rate numeric CHECK (rate > 0 AND rate <= 1000000 AND scale(rate) <= 18),
  observation_id uuid REFERENCES npay_app.finxplor_rate_observations(observation_id) ON DELETE RESTRICT,
  publisher_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  published_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest)=32),
  UNIQUE(currency,revision), UNIQUE(id,currency),
  CHECK ((source='PROVIDER')=(observation_id IS NOT NULL)),
  CHECK ((source='WITHDRAWN')=(rate IS NULL) AND (rate IS NULL)=(expires_at IS NULL)),
  CHECK (expires_at > published_at AND expires_at <= published_at + interval '24 hours')
);
ALTER TABLE npay_app.agent_exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.agent_exchange_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY published_read ON npay_app.agent_exchange_rates FOR SELECT TO npay_accounts USING (
  EXISTS (SELECT 1 FROM npay_app.accounts a WHERE a.id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
    AND a.role IN ('agent','admin')));
CREATE POLICY admin_publish ON npay_app.agent_exchange_rates FOR INSERT TO npay_accounts WITH CHECK (
  publisher_id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
  AND EXISTS (SELECT 1 FROM npay_app.accounts a WHERE a.id=publisher_id AND a.role='admin'));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.agent_exchange_rates
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.agent_exchange_rates FROM PUBLIC;
ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN agent_rate_id uuid,
  ADD FOREIGN KEY (agent_rate_id,receive_currency) REFERENCES npay_app.agent_exchange_rates(id,currency) ON DELETE RESTRICT;
