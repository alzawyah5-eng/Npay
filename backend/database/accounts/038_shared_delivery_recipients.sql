-- Share encrypted recipient details independently of private transfer drafts.
CREATE TABLE npay_app.delivery_recipient_records (
 id uuid PRIMARY KEY REFERENCES npay_app.finxplor_sandbox_drafts(id) ON DELETE RESTRICT,
 agent_id uuid NOT NULL, customer_id uuid NOT NULL, option_id text NOT NULL,
 request_key uuid NOT NULL, recipient_instruction bytea NOT NULL, observed_at timestamptz NOT NULL
);
CREATE INDEX delivery_recipient_lookup ON npay_app.delivery_recipient_records(customer_id,option_id,observed_at DESC,id DESC);
CREATE POLICY recipient_backfill ON npay_app.finxplor_sandbox_drafts FOR SELECT TO CURRENT_USER USING (true);
INSERT INTO npay_app.delivery_recipient_records
 SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction,observed_at
 FROM npay_app.finxplor_sandbox_drafts WHERE customer_id IS NOT NULL AND recipient_instruction IS NOT NULL;
DROP POLICY recipient_backfill ON npay_app.finxplor_sandbox_drafts;
CREATE FUNCTION npay_app.capture_delivery_recipient() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 INSERT INTO npay_app.delivery_recipient_records VALUES
 (NEW.id,NEW.agent_id,NEW.customer_id,NEW.option_id,NEW.request_key,NEW.recipient_instruction,NEW.observed_at);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_app.capture_delivery_recipient() FROM PUBLIC;
CREATE TRIGGER capture_delivery_recipient AFTER INSERT ON npay_app.finxplor_sandbox_drafts
 FOR EACH ROW WHEN (NEW.customer_id IS NOT NULL AND NEW.recipient_instruction IS NOT NULL)
 EXECUTE FUNCTION npay_app.capture_delivery_recipient();
CREATE FUNCTION npay_app.delivery_recipient_visible(customer_ uuid) RETURNS boolean LANGUAGE plpgsql STABLE
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid:=nullif(current_setting('npay.finxplor_actor',true),'')::uuid;
BEGIN
 IF actor IS NULL THEN RETURN false; END IF;
 RETURN EXISTS(SELECT FROM npay_private.directory_codes(actor,'mobile',ARRAY[customer_]));
END $$;
REVOKE ALL ON FUNCTION npay_app.delivery_recipient_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_app.delivery_recipient_visible(uuid) TO npay_accounts;
ALTER TABLE npay_app.delivery_recipient_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.delivery_recipient_records FORCE ROW LEVEL SECURITY;
CREATE POLICY recipient_read ON npay_app.delivery_recipient_records FOR SELECT TO npay_accounts
 USING (npay_app.delivery_recipient_visible(customer_id));
CREATE POLICY recipient_capture ON npay_app.delivery_recipient_records FOR INSERT
 WITH CHECK (pg_trigger_depth()>0 AND agent_id::text=current_setting('npay.finxplor_actor',true));
