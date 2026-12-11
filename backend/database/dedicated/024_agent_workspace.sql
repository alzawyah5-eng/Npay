-- Only the authenticated account server can supply the mobile account identity.
-- The bridge never accepts a caller-selected ledger organization or agent.
CREATE FUNCTION npay_private.mobile_workspace(account_ uuid, section_ text, before_ timestamptz, id_ uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE link npay_private.dashboard_agents; items jsonb;
BEGIN
  IF session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
  SELECT d.* INTO link FROM npay_private.dashboard_agents d JOIN npay.principals p
    ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
    WHERE d.account_id=account_ AND p.active AND p.role='agent';
  IF section_='home' THEN
    RETURN jsonb_build_object('asOf',statement_timestamp(),'wallet',(SELECT jsonb_build_object(
      'status',a.status,'restricted',o.frozen OR a.status<>'ACTIVE' OR EXISTS(SELECT FROM npay.holds h
        WHERE h.organization_id=a.organization_id AND h.active AND (h.agent_id IS NULL OR h.agent_id=a.id)),
      'availableMinor',w.balance_minor::text,'reservedMinor',r.balance_minor::text,'currency','AED',
      'pendingCustomers',(SELECT count(*) FROM npay.kyc_cases k WHERE k.organization_id=a.organization_id AND k.agent_id=a.id
        AND k.status IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW','CHANGES_REQUIRED') AND NOT EXISTS
        (SELECT FROM npay.kyc_cases n WHERE n.customer_id=k.customer_id AND (n.created_at,n.id)>(k.created_at,k.id))))
      FROM npay.agents a JOIN npay.organizations o ON o.id=a.organization_id
      LEFT JOIN npay.ledger_accounts w ON (w.organization_id,w.agent_id)=(a.organization_id,a.id) AND w.code='AGENT_AVAILABLE' AND w.book='CAPACITY'
      LEFT JOIN npay.ledger_accounts r ON (r.organization_id,r.agent_id)=(a.organization_id,a.id) AND r.code='AGENT_RESERVED' AND r.book='CAPACITY'
      WHERE (a.organization_id,a.id)=(link.organization_id,link.agent_id)));
  ELSIF section_='customers' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT c.id,c.created_at AS "createdAt",right(c.uin::text,8) AS "uinSuffix",k.status,k.valid_until AS "validUntil",
        c.phone_verified_at IS NOT NULL AS "phoneVerified",c.consent_at IS NOT NULL AS "hasConsent",k.id AS "caseId"
      FROM npay.customers c LEFT JOIN LATERAL (SELECT kc.* FROM npay.kyc_cases kc WHERE
        (kc.organization_id,kc.agent_id,kc.customer_id)=(c.organization_id,c.agent_id,c.id)
        ORDER BY kc.created_at DESC,kc.id DESC LIMIT 1) k ON true
      WHERE (c.organization_id,c.agent_id)=(link.organization_id,link.agent_id) AND (before_ IS NULL OR (c.created_at,c.id)<(before_,id_))
      ORDER BY c.created_at DESC,c.id DESC LIMIT 51) r;
  ELSIF section_='entries' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT e.id,e.created_at AS "createdAt",a.code,e.signed_minor::text AS "amountMinor",e.currency,e.journal_id AS "journalId"
      FROM npay.entries e JOIN npay.ledger_accounts a ON (a.organization_id,a.id)=(e.organization_id,e.account_id)
      WHERE (a.organization_id,a.agent_id)=(link.organization_id,link.agent_id) AND a.book='CAPACITY'
      AND (before_ IS NULL OR (e.created_at,e.id)<(before_,id_)) ORDER BY e.created_at DESC,e.id DESC LIMIT 51) r;
  ELSIF section_='commissions' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT c.id,c.created_at AS "createdAt",c.transfer_id AS "transferId",c.amount_minor::text AS "amountMinor",
        c.reversed_minor::text AS "reversedMinor" FROM npay.commission_accruals c WHERE
        (c.organization_id,c.agent_id)=(link.organization_id,link.agent_id) AND (before_ IS NULL OR (c.created_at,c.id)<(before_,id_))
      ORDER BY c.created_at DESC,c.id DESC LIMIT 51) r;
  ELSIF section_='transfers' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT t.id,t.created_at AS "createdAt",t.status,q.total_minor::text AS "debitMinor",q.target_currency AS currency,
        q.receive_minor::text AS "receiveMinor",q.fee_minor::text AS "feeMinor",rc.id AS "receiptId",
        rc.amount_minor::text AS "receiptMinor",rc.currency AS "receiptCurrency",rc.journal_id AS "journalId"
      FROM npay.transfers t JOIN npay.quotes q ON (q.organization_id,q.agent_id,q.id)=(t.organization_id,t.agent_id,t.quote_id)
      LEFT JOIN npay.receipts rc ON (rc.organization_id,rc.agent_id,rc.transfer_id)=(t.organization_id,t.agent_id,t.id)
      WHERE (t.organization_id,t.agent_id)=(link.organization_id,link.agent_id) AND (before_ IS NULL OR (t.created_at,t.id)<(before_,id_))
      ORDER BY t.created_at DESC,t.id DESC LIMIT 51) r;
  ELSE RAISE invalid_parameter_value;
  END IF;
  RETURN jsonb_build_object('items',coalesce(items,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION npay_private.mobile_workspace(uuid,text,timestamptz,uuid) FROM PUBLIC;

-- Local synthetic onboarding. The server restricts payloads to Npay's fixture kit.
-- Registration never establishes phone, document, sanctions or approval evidence.
CREATE TABLE npay_private.mobile_registrations (
  account_id uuid NOT NULL REFERENCES npay_private.dashboard_agents(account_id) ON DELETE RESTRICT,
  request_id uuid NOT NULL, digest bytea NOT NULL CHECK(octet_length(digest)=32),
  case_id uuid NOT NULL UNIQUE REFERENCES npay.kyc_cases(id) ON DELETE RESTRICT,
  PRIMARY KEY(account_id,request_id)
);
ALTER TABLE npay_private.mobile_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.mobile_registrations FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.mobile_registrations TO npay_owner USING(true) WITH CHECK(true);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_private.mobile_registrations
 FOR EACH STATEMENT EXECUTE FUNCTION npay_private.immutable();
CREATE FUNCTION npay_private.mobile_register_fixture(account_ uuid,request_ uuid,digest_ bytea,id_hmac_ bytea,
  profile_ bytea,front_ bytea,back_ bytea,front_digest_ bytea,back_digest_ bytea,dob_ date,issued_ date,expiry_ date,revise_ uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE link npay_private.dashboard_agents; old npay_private.mobile_registrations; customer_ uuid; result_ uuid; previous_ npay.kyc_cases;
BEGIN
 IF current_database()<>'npay_local' OR session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_;
 PERFORM npay_private.lock_org(link.organization_id);
 IF NOT EXISTS(SELECT FROM npay.agents a JOIN npay.principals p ON (p.organization_id,p.agent_id)=(a.organization_id,a.id)
   JOIN npay.organizations o ON o.id=a.organization_id WHERE (a.organization_id,a.id)=(link.organization_id,link.agent_id)
   AND p.id=link.principal_id AND p.role='agent' AND p.active AND a.status='ACTIVE' AND NOT o.frozen)
   OR EXISTS(SELECT FROM npay.holds WHERE organization_id=link.organization_id AND active AND (agent_id IS NULL OR agent_id=link.agent_id))
   THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO old FROM npay_private.mobile_registrations WHERE (account_id,request_id)=(account_,request_);
 IF FOUND THEN
   IF old.digest IS DISTINCT FROM digest_ THEN RAISE unique_violation; END IF;
   RETURN old.case_id;
 END IF;
 IF revise_ IS NULL THEN
   INSERT INTO npay.customers(organization_id,agent_id,uin,actor_id,encrypted_profile,key_version,dedup_version,identifier_hmac,consent_at)
   VALUES(link.organization_id,link.agent_id,gen_random_uuid(),link.principal_id,profile_,1,1,id_hmac_,now()) RETURNING id INTO customer_;
 ELSE
   SELECT * INTO STRICT previous_ FROM npay.kyc_cases WHERE (organization_id,agent_id,id)=(link.organization_id,link.agent_id,revise_);
   IF previous_.status<>'CHANGES_REQUIRED' OR EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=previous_.customer_id
     AND (n.created_at,n.id)>(previous_.created_at,previous_.id)) THEN RAISE check_violation; END IF;
   customer_:=previous_.customer_id;
   UPDATE npay.customers SET encrypted_profile=profile_,version=version+1 WHERE id=customer_ AND identifier_hmac=id_hmac_;
   IF NOT FOUND THEN RAISE check_violation; END IF;
 END IF;
 INSERT INTO npay.kyc_cases(organization_id,agent_id,customer_id,dob,issued_on,valid_until,status,submitted_by)
 VALUES(link.organization_id,link.agent_id,customer_,dob_,issued_,expiry_,'SUBMITTED',link.principal_id) RETURNING id INTO result_;
 INSERT INTO npay.kyc_documents(organization_id,agent_id,case_id,side,ciphertext,quality_pass,key_version,actor_id,source,digest)
 SELECT link.organization_id,link.agent_id,result_,side,encrypted,false,1,link.principal_id,'NPAY_MOBILE_FIXTURE',d
 FROM (VALUES ('front',front_,front_digest_),('back',back_,back_digest_)) AS docs(side,encrypted,d);
 INSERT INTO npay_private.mobile_registrations VALUES(account_,request_,digest_,result_);
 RETURN result_;
END $$;
REVOKE ALL ON FUNCTION npay_private.mobile_register_fixture(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid) FROM PUBLIC;
