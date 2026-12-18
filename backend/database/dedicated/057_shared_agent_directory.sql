-- Customer registration ownership is retained. Wallet, quote and draft ownership follows the serving agent.
CREATE OR REPLACE FUNCTION npay_private.directory_codes(actor_ uuid, section_ text, ids_ uuid[])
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
   JOIN npay.agents serving ON (serving.organization_id,serving.id)=(d.organization_id,d.agent_id)
   JOIN npay.organizations org_ ON org_.id=d.organization_id
   WHERE serving.status='ACTIVE' AND NOT org_.frozen AND d.account_id=actor_ AND p.active AND p.role='agent';
 ELSE RAISE insufficient_privilege;
 END IF;
 RETURN QUERY
 SELECT CASE WHEN section_ IN ('kyc','mobile_case') THEN k.id ELSE c.id END,c.id,c.customer_code,d.account_id
 FROM npay.customers c LEFT JOIN npay.kyc_cases k ON section_ IN ('kyc','mobile_case')
   AND (k.organization_id,k.agent_id,k.customer_id)=(c.organization_id,c.agent_id,c.id)
 LEFT JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(c.organization_id,c.agent_id)
 WHERE c.organization_id=org AND NOT c.is_fixture AND (section_ IN ('customers','kyc') OR section_='mobile' OR d.account_id=actor_)
 AND CASE WHEN section_ IN ('kyc','mobile_case') THEN k.id ELSE c.id END=ANY(ids_);
END $$;

CREATE OR REPLACE FUNCTION npay_private.mobile_workspace(account_ uuid, section_ text, before_ timestamptz, id_ uuid)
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
        AND EXISTS (SELECT FROM npay.customers c WHERE c.id=k.customer_id AND NOT c.is_fixture)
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
      WHERE NOT c.is_fixture AND c.organization_id=link.organization_id
        AND EXISTS (SELECT FROM npay.agents a JOIN npay.organizations o ON o.id=a.organization_id WHERE a.id=link.agent_id AND a.status='ACTIVE' AND NOT o.frozen)
        AND NOT EXISTS (SELECT FROM npay.kyc_documents doc WHERE doc.case_id=k.id AND doc.source='NPAY_MOBILE_FIXTURE') AND (before_ IS NULL OR (c.created_at,c.id)<(before_,id_))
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

CREATE OR REPLACE FUNCTION npay_private.mobile_transfer_customer_ready(account_ uuid, customer_ uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT session_user='npay_accounts' AND EXISTS (
    SELECT FROM npay_private.dashboard_agents link
    JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(link.organization_id,link.agent_id,link.principal_id)
    JOIN npay.agents a ON (a.organization_id,a.id)=(link.organization_id,link.agent_id)
    JOIN npay.organizations o ON o.id=a.organization_id
    JOIN npay.customers c ON c.organization_id=a.organization_id
    JOIN LATERAL (SELECT k.* FROM npay.kyc_cases k WHERE (k.organization_id,k.agent_id,k.customer_id)=(c.organization_id,c.agent_id,c.id)
      ORDER BY k.created_at DESC,k.id DESC LIMIT 1) k ON true
    WHERE link.account_id=account_ AND c.id=customer_ AND NOT c.is_fixture AND p.active AND p.role='agent'
      AND a.status='ACTIVE' AND NOT o.frozen AND c.consent_at IS NOT NULL
      AND k.status='APPROVED' AND k.verified_at IS NOT NULL AND k.screening_clear
      AND current_date BETWEEN k.issued_on AND k.valid_until
      AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL)
      AND NOT EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=o.id AND h.active
        AND (h.agent_id IS NULL OR h.agent_id IN (a.id,c.agent_id)) AND h.transfer_id IS NULL)
  )
$$;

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
     WHERE beneficiary_id=id_ AND actor_id=link.principal_id AND revision=expected_ AND source='AGENT_SYNTHETIC') THEN RAISE check_violation; END IF;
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
   coalesce(writer.account_id=account_,false) AS editable,writer.account_id AS "cipherAccountId",CASE WHEN v.id IS NOT NULL THEN encode(b.encrypted_wallet,'hex') END AS "walletCipher"
 FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]) d
 JOIN npay.beneficiaries b ON b.customer_id=d.customer_id
 LEFT JOIN npay.beneficiary_versions v ON (v.organization_id,v.agent_id,v.beneficiary_id,v.revision)=
 (b.organization_id,b.agent_id,b.id,b.version) AND v.source='AGENT_SYNTHETIC'
 LEFT JOIN npay_private.dashboard_agents writer ON writer.organization_id=b.organization_id AND writer.principal_id=v.actor_id
 WHERE b.customer_id=customer_ ORDER BY b.created_at DESC,b.id DESC LIMIT 100) r
$$;

CREATE OR REPLACE FUNCTION npay_private.mobile_beneficiaries(account_ uuid, customer_ uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item - 'walletCipher' - 'cipherAccountId' ORDER BY position),'[]'::jsonb)
 FROM jsonb_array_elements(npay_private.mobile_beneficiary_records(account_,customer_))
 WITH ORDINALITY AS rows_(item,position)
$$;


CREATE OR REPLACE FUNCTION npay_private.mobile_wallet_quote(account_ uuid,customer_ uuid,beneficiary_ uuid,amount_ bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('route',b.route,'revision',b.version,'customerEligible',
   coalesce(k.status='APPROVED' AND current_date BETWEEN k.issued_on AND k.valid_until
     AND k.screening_clear AND k.verified_at IS NOT NULL AND c.consent_at IS NOT NULL
     AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL),false),
   'restricted',a.status<>'ACTIVE' OR o.frozen OR EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=d.organization_id
     AND (h.agent_id IS NULL OR h.agent_id IN (a.id,c.agent_id)) AND h.active AND h.transfer_id IS NULL),
   'quote',CASE WHEN q.id IS NULL THEN NULL ELSE jsonb_build_object('reference',q.id,'sendMinor',q.send_minor::text,'feeMinor',q.fee_minor::text,
     'totalMinor',q.total_minor::text,'receiveMinor',q.receive_minor::text,'currency',q.target_currency,'expiresAt',q.expires_at,
     'expired',q.expires_at<=now(),'rate',p.rate::text,'hasConsent',cn.id IS NOT NULL,
     'paymentVerified',coalesce(pe.verified AND pe.amount_minor=q.total_minor,false),'transferId',t.id,'transferStatus',t.status) END)
 FROM npay_private.dashboard_agents d JOIN npay.principals principal ON (principal.organization_id,principal.agent_id,principal.id)=(d.organization_id,d.agent_id,d.principal_id)
 JOIN npay.agents a ON (a.organization_id,a.id)=(d.organization_id,d.agent_id) JOIN npay.organizations o ON o.id=a.organization_id
 JOIN npay.customers c ON NOT c.is_fixture AND (c.organization_id,c.id)=(d.organization_id,customer_)
 JOIN npay.beneficiaries b ON (b.organization_id,b.agent_id,b.customer_id,b.id)=(d.organization_id,c.agent_id,c.id,beneficiary_)
 LEFT JOIN LATERAL (SELECT x.* FROM npay.kyc_cases x WHERE (x.organization_id,x.agent_id,x.customer_id)=(d.organization_id,c.agent_id,c.id) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) k ON true
 LEFT JOIN LATERAL (SELECT x.* FROM npay.quotes x WHERE (x.organization_id,x.agent_id,x.customer_id,x.case_id,x.beneficiary_id,x.beneficiary_version,x.send_minor)=(d.organization_id,d.agent_id,c.id,k.id,b.id,b.version,amount_) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) q ON true
 LEFT JOIN npay.policies p ON (p.organization_id,p.id)=(q.organization_id,q.policy_id)
 LEFT JOIN npay.consents cn ON (cn.organization_id,cn.agent_id,cn.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.payment_evidence pe ON (pe.organization_id,pe.agent_id,pe.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.transfers t ON (t.organization_id,t.agent_id,t.quote_id)=(q.organization_id,q.agent_id,q.id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND principal.active AND principal.role='agent' AND amount_ BETWEEN 1 AND 999999999999
$$;
