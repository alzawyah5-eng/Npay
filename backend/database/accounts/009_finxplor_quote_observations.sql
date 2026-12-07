CREATE TABLE npay_app.finxplor_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES npay_app.finxplor_accounts ON DELETE RESTRICT,
  source_currency text NOT NULL CHECK(source_currency IN ('USD','AED','EUR','INR','BDT','PHP','PKR')),
  source_minor bigint NOT NULL CHECK(source_minor>0),destination_currency text NOT NULL CHECK(destination_currency IN ('INR','BDT','PHP','PKR')),
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(source_currency<>destination_currency),UNIQUE(account_id,id)
);
CREATE INDEX finxplor_quotes_pair_time ON npay_app.finxplor_quotes(account_id,source_currency,destination_currency,observed_at DESC,id DESC);
CREATE TABLE npay_app.finxplor_quote_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL,quote_id uuid NOT NULL,
  method text NOT NULL CHECK(length(method) BETWEEN 1 AND 100),rate numeric(58,18) NOT NULL CHECK(rate>0),
  receive_minor bigint NOT NULL CHECK(receive_minor>0),UNIQUE(account_id,quote_id,method),
  FOREIGN KEY(account_id,quote_id) REFERENCES npay_app.finxplor_quotes(account_id,id) ON DELETE RESTRICT
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['finxplor_quotes','finxplor_quote_methods'] LOOP
    EXECUTE format('ALTER TABLE npay_app.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE npay_app.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY finxplor_scope ON npay_app.%I TO npay_accounts USING (account_id::text=current_setting(''npay.finxplor_account'',true)) WITH CHECK (account_id::text=current_setting(''npay.finxplor_account'',true))',t);
    EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.%I FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change()',t);
    EXECUTE format('REVOKE ALL ON npay_app.%I FROM PUBLIC',t);
  END LOOP;
END $$;
ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN quote_observation_id uuid,
  ADD FOREIGN KEY(provider_account_id,quote_observation_id) REFERENCES npay_app.finxplor_quotes(account_id,id) ON DELETE RESTRICT;
CREATE INDEX finxplor_draft_quote ON npay_app.finxplor_sandbox_drafts(provider_account_id,quote_observation_id)
  WHERE quote_observation_id IS NOT NULL;
