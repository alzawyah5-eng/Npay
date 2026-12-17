-- Human-readable references only. UUIDs remain the ownership and authorization keys.
ALTER TABLE npay.customers ADD COLUMN customer_code text;
CREATE SEQUENCE npay_private.customer_code_seq;
WITH numbered AS (
 SELECT id, row_number() OVER (ORDER BY created_at,id)::text AS n FROM npay.customers
)
UPDATE npay.customers t SET customer_code='CU-'||lpad(n,greatest(6,length(n)),'0')
FROM numbered WHERE numbered.id=t.id;
SELECT setval('npay_private.customer_code_seq',count(customer_code)+1,false) FROM npay.customers;
ALTER TABLE npay.customers ADD UNIQUE (customer_code),
 ADD CHECK (customer_code ~ '^CU-[0-9]{6,}$');
ALTER TABLE npay.customers ALTER COLUMN customer_code SET NOT NULL;
CREATE FUNCTION npay_private.assign_customer_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE n text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.customer_code IS DISTINCT FROM OLD.customer_code THEN RAISE check_violation; END IF;
 ELSIF NEW.customer_code IS NOT NULL THEN RAISE check_violation;
 ELSE
   
   n:=nextval('npay_private.customer_code_seq')::text;
   NEW.customer_code:='CU-'||lpad(n,greatest(6,length(n)),'0');
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_private.assign_customer_code() FROM PUBLIC;
CREATE TRIGGER assign_customer_code BEFORE INSERT OR UPDATE OF customer_code ON npay.customers
 FOR EACH ROW EXECUTE FUNCTION npay_private.assign_customer_code();

CREATE FUNCTION npay_private.fixed_beneficiary_owner() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF (NEW.organization_id,NEW.agent_id,NEW.customer_id,NEW.id) IS DISTINCT FROM
    (OLD.organization_id,OLD.agent_id,OLD.customer_id,OLD.id) THEN RAISE foreign_key_violation; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_private.fixed_beneficiary_owner() FROM PUBLIC;
CREATE TRIGGER fixed_beneficiary_owner BEFORE UPDATE ON npay.beneficiaries
 FOR EACH ROW EXECUTE FUNCTION npay_private.fixed_beneficiary_owner();

CREATE FUNCTION npay_private.directory_codes(actor_ uuid, section_ text, ids_ uuid[])
RETURNS TABLE(row_id uuid,customer_id uuid,customer_code text,account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid;
BEGIN
 IF session_user<>'npay_accounts' OR cardinality(ids_)>51 THEN RAISE insufficient_privilege; END IF;
 IF section_ IN ('customers','kyc') THEN
   org:=npay_private.dashboard_org(actor_);
 ELSIF section_ IN ('mobile','mobile_case') THEN
   SELECT d.organization_id INTO STRICT org FROM npay_private.dashboard_agents d
   JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
   WHERE d.account_id=actor_ AND p.active AND p.role='agent';
 ELSE RAISE insufficient_privilege;
 END IF;
 RETURN QUERY
 SELECT CASE WHEN section_ IN ('kyc','mobile_case') THEN k.id ELSE c.id END,c.id,c.customer_code,d.account_id
 FROM npay.customers c LEFT JOIN npay.kyc_cases k ON section_ IN ('kyc','mobile_case')
   AND (k.organization_id,k.agent_id,k.customer_id)=(c.organization_id,c.agent_id,c.id)
 LEFT JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(c.organization_id,c.agent_id)
 WHERE c.organization_id=org AND (section_ IN ('customers','kyc') OR d.account_id=actor_)
 AND CASE WHEN section_ IN ('kyc','mobile_case') THEN k.id ELSE c.id END=ANY(ids_);
END $$;

CREATE FUNCTION npay_private.mobile_recipient_matches(account_ uuid,customer_ uuid,recipient_ uuid,route_ text,revision_ integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]) d
 JOIN npay.beneficiaries b ON b.customer_id=d.customer_id
 WHERE (b.id,b.route,b.version)=(recipient_,route_,revision_))
$$;

CREATE OR REPLACE FUNCTION npay_private.mobile_beneficiaries(account_ uuid,customer_ uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC),'[]') FROM (
 SELECT b.id,b.customer_id AS "customerId",b.route,b.version,b.created_at AS "createdAt",
   v.id IS NOT NULL AS editable,CASE WHEN v.id IS NOT NULL THEN encode(b.encrypted_wallet,'hex') END AS "walletCipher"
 FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]) d
 JOIN npay.beneficiaries b ON b.customer_id=d.customer_id
 LEFT JOIN npay.beneficiary_versions v ON (v.organization_id,v.agent_id,v.beneficiary_id,v.revision)=
 (b.organization_id,b.agent_id,b.id,b.version) AND v.source='AGENT_SYNTHETIC'
 WHERE b.customer_id=customer_ ORDER BY b.created_at DESC,b.id DESC LIMIT 100) r
$$;
REVOKE ALL ON FUNCTION npay_private.directory_codes(uuid,text,uuid[]),
 npay_private.mobile_recipient_matches(uuid,uuid,uuid,text,integer),npay_private.mobile_beneficiaries(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.directory_codes(uuid,text,uuid[]),
 npay_private.mobile_recipient_matches(uuid,uuid,uuid,text,integer),npay_private.mobile_beneficiaries(uuid,uuid) TO npay_accounts;
