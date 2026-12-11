DO $$ BEGIN
  IF current_database()<>'npay_local' OR current_user<>'npay_accounts' THEN RAISE EXCEPTION 'Unexpected Npay database'; END IF;
END $$;

CREATE TABLE npay_app.finxplor_trial_orders (
  draft_id uuid PRIMARY KEY, agent_id uuid NOT NULL, checker_id uuid NOT NULL REFERENCES npay_app.accounts ON DELETE RESTRICT,
  CHECK (checker_id<>agent_id),
  FOREIGN KEY(draft_id,agent_id) REFERENCES npay_app.finxplor_sandbox_drafts(id,agent_id) ON DELETE RESTRICT,
  terms_digest text NOT NULL CHECK(terms_digest ~ '^[a-f0-9]{64}$'),
  body_digest text NOT NULL CHECK(body_digest ~ '^[a-f0-9]{64}$'),
  account_digest text NOT NULL, beneficiary_digest text NOT NULL, sender_digest text NOT NULL,
  funding_ref text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  source_minor bigint NOT NULL CHECK(source_minor>0), currency text NOT NULL CHECK(currency IN ('BDT','PKR','INR')),
  receive_minor bigint NOT NULL CHECK(receive_minor>0), fee_minor bigint NOT NULL CHECK(fee_minor>=0),
  debit_minor bigint NOT NULL CHECK(debit_minor>0 AND debit_minor::numeric=source_minor::numeric+fee_minor),
  max_debit_minor bigint NOT NULL CHECK(max_debit_minor>=debit_minor), rate numeric(58,18) NOT NULL CHECK(rate>0),
  state text NOT NULL CHECK(state IN ('AWAITING_CHECKER','QUEUED','OUTCOME_UNKNOWN','PROCESSING','COMPLETED','DECLINED','EXPIRED','FAILED','MANUAL_REVIEW')),
  provider_ref text UNIQUE, actual jsonb, last_code text, lease uuid, polls integer NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(), created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- One outstanding trial across the dedicated sandbox wallet, including ambiguous debits.
CREATE UNIQUE INDEX finxplor_one_open_reservation ON npay_app.finxplor_trial_orders ((true))
  WHERE state IN ('QUEUED','OUTCOME_UNKNOWN','PROCESSING','MANUAL_REVIEW');
CREATE INDEX finxplor_trial_due ON npay_app.finxplor_trial_orders(due_at,draft_id)
  WHERE state IN ('QUEUED','OUTCOME_UNKNOWN','PROCESSING');
CREATE TRIGGER retained BEFORE DELETE OR TRUNCATE ON npay_app.finxplor_trial_orders
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
CREATE TRIGGER immutable_terms BEFORE UPDATE OF draft_id,agent_id,checker_id,terms_digest,body_digest,
  account_digest,beneficiary_digest,sender_digest,funding_ref,expires_at,source_minor,currency,receive_minor,
  fee_minor,debit_minor,max_debit_minor,rate,created_at ON npay_app.finxplor_trial_orders
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
CREATE FUNCTION npay_app.guard_trial_transition() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF OLD.provider_ref IS NOT NULL AND NEW.provider_ref IS DISTINCT FROM OLD.provider_ref THEN
    RAISE EXCEPTION 'Provider reference is immutable';
  END IF;
  IF NEW.state=OLD.state OR
    (OLD.state='AWAITING_CHECKER' AND NEW.state IN ('DECLINED','QUEUED')) OR
    (OLD.state='QUEUED' AND NEW.state IN ('OUTCOME_UNKNOWN','EXPIRED')) OR
    (OLD.state IN ('OUTCOME_UNKNOWN','PROCESSING') AND NEW.state IN ('OUTCOME_UNKNOWN','PROCESSING','MANUAL_REVIEW','COMPLETED','FAILED')) OR
    (OLD.state='MANUAL_REVIEW' AND NEW.state='OUTCOME_UNKNOWN') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Invalid trial transition';
END $$;
REVOKE ALL ON FUNCTION npay_app.guard_trial_transition() FROM PUBLIC;
CREATE TRIGGER trial_transition BEFORE UPDATE ON npay_app.finxplor_trial_orders
FOR EACH ROW EXECUTE FUNCTION npay_app.guard_trial_transition();

CREATE TABLE npay_app.finxplor_trial_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), draft_id uuid NOT NULL REFERENCES npay_app.finxplor_trial_orders ON DELETE RESTRICT,
  kind text NOT NULL, actor_id uuid REFERENCES npay_app.accounts ON DELETE RESTRICT,
  usd_minor bigint, evidence jsonb NOT NULL DEFAULT '{}', recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind IN ('RESERVED','CONSUMED','RELEASED') AND usd_minor IS NOT NULL AND usd_minor>0)
    OR (kind NOT IN ('RESERVED','CONSUMED','RELEASED') AND usd_minor IS NULL))
);
CREATE UNIQUE INDEX finxplor_trial_once ON npay_app.finxplor_trial_events(draft_id,kind)
  WHERE kind IN ('REQUESTED','RESERVED','DISPATCH_CLAIM');
CREATE UNIQUE INDEX finxplor_trial_resolution ON npay_app.finxplor_trial_events(draft_id)
  WHERE kind IN ('CONSUMED','RELEASED');
CREATE INDEX finxplor_trial_event_history ON npay_app.finxplor_trial_events(draft_id,recorded_at,id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_trial_events
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();

ALTER TABLE npay_app.finxplor_trial_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_trial_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_trial_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_trial_events FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_operator_read ON npay_app.finxplor_trial_orders FOR SELECT USING (
  current_setting('npay.finxplor_account',true)='9bce915a-7c7c-4d12-b527-5536e4000001' OR
  nullif(current_setting('npay.finxplor_actor',true),'')::uuid IN (agent_id,checker_id));
CREATE POLICY trial_maker ON npay_app.finxplor_trial_orders FOR INSERT WITH CHECK (
  state='AWAITING_CHECKER' AND agent_id::text=current_setting('npay.finxplor_actor',true)
  AND EXISTS (SELECT FROM npay_app.accounts a WHERE a.id=agent_id AND a.role='agent')
  AND EXISTS (SELECT FROM npay_app.accounts a WHERE a.id=checker_id AND a.role='admin'));
CREATE POLICY trial_change ON npay_app.finxplor_trial_orders FOR UPDATE USING (
  current_setting('npay.finxplor_account',true)='9bce915a-7c7c-4d12-b527-5536e4000001' OR
  (state='AWAITING_CHECKER' AND checker_id::text=current_setting('npay.finxplor_actor',true)))
  WITH CHECK (current_setting('npay.finxplor_account',true)='9bce915a-7c7c-4d12-b527-5536e4000001'
    OR (state IN ('QUEUED','DECLINED') AND checker_id::text=current_setting('npay.finxplor_actor',true)));
CREATE POLICY trial_event_read ON npay_app.finxplor_trial_events FOR SELECT USING (
  EXISTS (SELECT FROM npay_app.finxplor_trial_orders o WHERE o.draft_id=npay_app.finxplor_trial_events.draft_id));
CREATE POLICY trial_event_insert ON npay_app.finxplor_trial_events FOR INSERT WITH CHECK (
  EXISTS (SELECT FROM npay_app.finxplor_trial_orders o WHERE o.draft_id=npay_app.finxplor_trial_events.draft_id)
  AND ((actor_id IS NULL AND current_setting('npay.finxplor_account',true)='9bce915a-7c7c-4d12-b527-5536e4000001')
  OR actor_id::text=current_setting('npay.finxplor_actor',true)));
REVOKE ALL ON npay_app.finxplor_trial_events,npay_app.finxplor_trial_orders FROM PUBLIC;
