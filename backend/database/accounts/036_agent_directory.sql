-- Human-readable references only. UUIDs remain the ownership and authorization keys.
ALTER TABLE npay_app.accounts ADD COLUMN agent_code text;
CREATE SEQUENCE npay_app.agent_code_seq;
WITH numbered AS (
 SELECT id, row_number() OVER (ORDER BY created_at,id)::text AS n FROM npay_app.accounts WHERE role='agent'
)
UPDATE npay_app.accounts t SET agent_code='AG-'||lpad(n,greatest(6,length(n)),'0')
FROM numbered WHERE numbered.id=t.id;
SELECT setval('npay_app.agent_code_seq',count(agent_code)+1,false) FROM npay_app.accounts;
ALTER TABLE npay_app.accounts ADD UNIQUE (agent_code),
 ADD CHECK ((role='agent') = (agent_code IS NOT NULL) AND agent_code ~ '^AG-[0-9]{6,}$');
CREATE FUNCTION npay_app.assign_agent_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE n text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.agent_code IS DISTINCT FROM OLD.agent_code THEN RAISE check_violation; END IF;
 ELSIF NEW.agent_code IS NOT NULL THEN RAISE check_violation;
 ELSE
   IF NEW.role<>'agent' THEN RETURN NEW; END IF;
   n:=nextval('npay_app.agent_code_seq')::text;
   NEW.agent_code:='AG-'||lpad(n,greatest(6,length(n)),'0');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_app.assign_agent_code() FROM PUBLIC;
CREATE TRIGGER assign_agent_code BEFORE INSERT OR UPDATE OF agent_code ON npay_app.accounts
 FOR EACH ROW EXECUTE FUNCTION npay_app.assign_agent_code();

-- The accounts service owns these tables but cannot query the ledger tables directly.
CREATE FUNCTION npay_app.check_wallet_owner() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE revision_ integer;
BEGIN
 IF TG_OP='UPDATE' THEN RAISE foreign_key_violation; END IF;
 IF TG_TABLE_NAME='mobile_wallet_drafts' THEN revision_:=NEW.beneficiary_version;
 ELSE revision_:=NEW.revision; END IF;
 IF NOT npay_private.mobile_recipient_matches(NEW.account_id,NEW.customer_id,NEW.beneficiary_id,NEW.route,revision_)
 THEN RAISE foreign_key_violation; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_app.check_wallet_owner() FROM PUBLIC;
CREATE TRIGGER check_wallet_owner BEFORE INSERT OR UPDATE OF account_id,customer_id,beneficiary_id,beneficiary_version,route
 ON npay_app.mobile_wallet_drafts FOR EACH ROW EXECUTE FUNCTION npay_app.check_wallet_owner();
CREATE TRIGGER check_wallet_owner BEFORE INSERT OR UPDATE OF account_id,customer_id,beneficiary_id,revision,route
 ON npay_app.synthetic_wallet_quotes FOR EACH ROW EXECUTE FUNCTION npay_app.check_wallet_owner();

CREATE FUNCTION npay_app.check_delivery_owner() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.agent_id,NEW.customer_id,NEW.option_id) IS DISTINCT FROM
 (OLD.agent_id,OLD.customer_id,OLD.option_id) THEN RAISE foreign_key_violation; END IF;
 IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
   SELECT FROM npay_private.directory_codes(NEW.agent_id,'mobile',ARRAY[NEW.customer_id])
 ) THEN RAISE foreign_key_violation; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_app.check_delivery_owner() FROM PUBLIC;
CREATE TRIGGER check_delivery_owner BEFORE INSERT OR UPDATE OF agent_id,customer_id,option_id
 ON npay_app.finxplor_sandbox_drafts FOR EACH ROW EXECUTE FUNCTION npay_app.check_delivery_owner();
CREATE INDEX delivery_customer_recipients ON npay_app.finxplor_sandbox_drafts
 (agent_id,customer_id,option_id,observed_at DESC,id DESC) WHERE recipient_instruction IS NOT NULL;
