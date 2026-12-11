-- Only scoped, synthetic wallet beneficiaries. Provider validation is independent.
CREATE FUNCTION npay_private.mobile_beneficiaries(account_ uuid,customer_ uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC),'[]') FROM (
 SELECT b.id,b.route,b.version,b.created_at AS "createdAt",EXISTS(SELECT FROM npay.beneficiary_versions v WHERE
  v.beneficiary_id=b.id AND v.revision=b.version AND v.source='AGENT_SYNTHETIC') AS editable
 FROM npay.beneficiaries b JOIN npay_private.dashboard_agents d ON (b.organization_id,b.agent_id)=(d.organization_id,d.agent_id)
 JOIN npay.principals p ON (d.organization_id,d.principal_id)=(p.organization_id,p.id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND p.active AND b.customer_id=customer_
 ORDER BY b.created_at DESC,b.id DESC LIMIT 100) r
$$;
CREATE FUNCTION npay_private.mobile_save_beneficiary(account_ uuid,customer_ uuid,id_ uuid,expected_ integer,route_ text,cipher_ bytea,digest_ bytea)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE link npay_private.dashboard_agents; current_ npay.beneficiaries; revision_ npay.beneficiary_versions;
BEGIN
 IF current_database()<>'npay_local' OR session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
 IF expected_ IS NULL OR expected_<0 OR route_ NOT IN ('BDT_BKASH','PHP_GCASH') OR octet_length(digest_)<>32 OR octet_length(cipher_) NOT BETWEEN 29 AND 2048 THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_;
 PERFORM npay_private.lock_org(link.organization_id);
 IF NOT EXISTS(SELECT FROM npay.customers c JOIN npay.agents a ON (a.organization_id,a.id)=(c.organization_id,c.agent_id)
   JOIN npay.organizations o ON o.id=c.organization_id JOIN npay.principals p ON p.id=link.principal_id
   WHERE (c.organization_id,c.agent_id,c.id)=(link.organization_id,link.agent_id,customer_) AND a.status='ACTIVE' AND p.active AND NOT o.frozen)
   OR EXISTS(SELECT FROM npay.holds WHERE organization_id=link.organization_id AND agent_id=link.agent_id AND active) THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO revision_ FROM npay.beneficiary_versions WHERE organization_id=link.organization_id AND agent_id=link.agent_id AND beneficiary_id=id_ AND revision=expected_+1;
 SELECT * INTO current_ FROM npay.beneficiaries WHERE (organization_id,agent_id,customer_id,id)=(link.organization_id,link.agent_id,customer_,id_);
 IF revision_.id IS NOT NULL THEN
   IF current_.id IS NULL OR revision_.source<>'AGENT_SYNTHETIC' OR revision_.digest<>digest_ THEN RAISE unique_violation; END IF;
   RETURN revision_.revision;
 END IF;
 IF expected_=0 THEN
   INSERT INTO npay.beneficiaries(id,organization_id,agent_id,customer_id,encrypted_wallet,key_version,route)
     VALUES(id_,link.organization_id,link.agent_id,customer_,cipher_,1,route_);
 ELSE
   IF current_.id IS NULL OR current_.version<>expected_ OR NOT EXISTS(SELECT FROM npay.beneficiary_versions
     WHERE beneficiary_id=id_ AND revision=expected_ AND source='AGENT_SYNTHETIC') THEN RAISE check_violation; END IF;
   UPDATE npay.beneficiaries SET encrypted_wallet=cipher_,route=route_,version=expected_+1 WHERE id=id_;
 END IF;
 INSERT INTO npay.beneficiary_versions(organization_id,agent_id,actor_id,source,digest,beneficiary_id,revision,encrypted_wallet,key_version,route)
 VALUES(link.organization_id,link.agent_id,link.principal_id,'AGENT_SYNTHETIC',digest_,id_,expected_+1,cipher_,1,route_);
 RETURN expected_+1;
END $$;
REVOKE ALL ON FUNCTION npay_private.mobile_beneficiaries(uuid,uuid),npay_private.mobile_save_beneficiary(uuid,uuid,uuid,integer,text,bytea,bytea) FROM PUBLIC;
