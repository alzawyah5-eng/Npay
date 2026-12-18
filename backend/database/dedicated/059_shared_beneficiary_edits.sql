CREATE OR REPLACE FUNCTION npay_private.mobile_save_beneficiary(account_ uuid,customer_ uuid,id_ uuid,expected_ integer,route_ text,cipher_ bytea,digest_ bytea)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE registration_agent uuid; link npay_private.dashboard_agents; current_ npay.beneficiaries; revision_ npay.beneficiary_versions;
BEGIN
 IF current_database()<>'npay_local' OR session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
 IF expected_ IS NULL OR expected_<0 OR route_ NOT IN ('BDT_BKASH','PHP_GCASH') OR octet_length(digest_)<>32 OR octet_length(cipher_) NOT BETWEEN 29 AND 2048 THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_;
 PERFORM npay_private.lock_org(link.organization_id);
 SELECT c.agent_id INTO STRICT registration_agent FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]) scope_
 JOIN npay.customers c ON c.id=scope_.customer_id;
 IF EXISTS(SELECT FROM npay.holds WHERE organization_id=link.organization_id AND active AND (agent_id IS NULL OR agent_id IN (registration_agent,link.agent_id))) THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO revision_ FROM npay.beneficiary_versions WHERE organization_id=link.organization_id AND agent_id=registration_agent AND beneficiary_id=id_ AND revision=expected_+1;
 SELECT * INTO current_ FROM npay.beneficiaries WHERE (organization_id,agent_id,customer_id,id)=(link.organization_id,registration_agent,customer_,id_);
 IF revision_.id IS NOT NULL THEN
   IF current_.id IS NULL OR revision_.actor_id<>link.principal_id OR revision_.source<>'AGENT_SYNTHETIC' OR revision_.digest<>digest_ THEN RAISE unique_violation; END IF;
   RETURN revision_.revision;
 END IF;
 IF expected_=0 THEN
   INSERT INTO npay.beneficiaries(id,organization_id,agent_id,customer_id,encrypted_wallet,key_version,route)
     VALUES(id_,link.organization_id,registration_agent,customer_,cipher_,1,route_);
 ELSE
   IF current_.id IS NULL OR current_.version<>expected_ OR NOT EXISTS(SELECT FROM npay.beneficiary_versions
     WHERE organization_id=link.organization_id AND agent_id=registration_agent AND beneficiary_id=id_ AND revision=expected_ AND source='AGENT_SYNTHETIC') THEN RAISE check_violation; END IF;
   UPDATE npay.beneficiaries SET encrypted_wallet=cipher_,route=route_,version=expected_+1 WHERE id=id_;
 END IF;
 INSERT INTO npay.beneficiary_versions(organization_id,agent_id,actor_id,source,digest,beneficiary_id,revision,encrypted_wallet,key_version,route)
 VALUES(link.organization_id,registration_agent,link.principal_id,'AGENT_SYNTHETIC',digest_,id_,expected_+1,cipher_,1,route_);
 RETURN expected_+1;
END $$;

CREATE OR REPLACE FUNCTION npay_private.mobile_beneficiary_records(account_ uuid,customer_ uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC),'[]') FROM (
 SELECT b.id,b.customer_id AS "customerId",b.route,b.version,b.created_at AS "createdAt",
   (writer.account_id IS NOT NULL) AS editable,writer.account_id AS "cipherAccountId",CASE WHEN v.id IS NOT NULL THEN encode(b.encrypted_wallet,'hex') END AS "walletCipher"
 FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]) d
 JOIN npay.beneficiaries b ON b.customer_id=d.customer_id
 LEFT JOIN npay.beneficiary_versions v ON (v.organization_id,v.agent_id,v.beneficiary_id,v.revision)=
 (b.organization_id,b.agent_id,b.id,b.version) AND v.source='AGENT_SYNTHETIC'
 LEFT JOIN npay_private.dashboard_agents writer ON writer.organization_id=b.organization_id AND writer.principal_id=v.actor_id
 WHERE b.customer_id=customer_ ORDER BY b.created_at DESC,b.id DESC LIMIT 100) r
$$;
