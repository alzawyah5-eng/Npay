-- Allow local mock transfer trials to omit SMS verification without marking
-- the stored phone as verified. Live provider and financial checks stay intact.
CREATE FUNCTION npay_private.transfer_phone_requirement_met(verified_ boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(verified_,false) OR (
    current_database()='npay_local' AND
    session_user IN ('npay_accounts','npay_api','npay_worker') AND
    current_setting('npay.nonprod_phone_transfer_bypass',true)='true'
  )
$$;
REVOKE ALL ON FUNCTION npay_private.transfer_phone_requirement_met(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.transfer_phone_requirement_met(boolean) TO npay_owner;

CREATE OR REPLACE FUNCTION npay_private.mobile_wallet_quote(account_ uuid,customer_ uuid,beneficiary_ uuid,amount_ bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('route',b.route,'revision',b.version,'customerEligible',
   coalesce(k.status='APPROVED' AND current_date BETWEEN k.issued_on AND k.valid_until
     AND k.screening_clear AND k.verified_at IS NOT NULL AND c.consent_at IS NOT NULL
     AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL),false),
   'restricted',a.status<>'ACTIVE' OR o.frozen OR EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=d.organization_id
     AND (h.agent_id IS NULL OR h.agent_id=a.id) AND h.active AND h.transfer_id IS NULL),
   'quote',CASE WHEN q.id IS NULL THEN NULL ELSE jsonb_build_object('reference',q.id,'sendMinor',q.send_minor::text,'feeMinor',q.fee_minor::text,
     'totalMinor',q.total_minor::text,'receiveMinor',q.receive_minor::text,'currency',q.target_currency,'expiresAt',q.expires_at,
     'expired',q.expires_at<=now(),'rate',p.rate::text,'hasConsent',cn.id IS NOT NULL,
     'paymentVerified',coalesce(pe.verified AND pe.amount_minor=q.total_minor,false),'transferId',t.id,'transferStatus',t.status) END)
 FROM npay_private.dashboard_agents d JOIN npay.principals principal ON (principal.organization_id,principal.agent_id,principal.id)=(d.organization_id,d.agent_id,d.principal_id)
 JOIN npay.agents a ON (a.organization_id,a.id)=(d.organization_id,d.agent_id) JOIN npay.organizations o ON o.id=a.organization_id
 JOIN npay.customers c ON (c.organization_id,c.agent_id,c.id)=(d.organization_id,d.agent_id,customer_)
 JOIN npay.beneficiaries b ON (b.organization_id,b.agent_id,b.customer_id,b.id)=(d.organization_id,d.agent_id,c.id,beneficiary_)
 LEFT JOIN LATERAL (SELECT x.* FROM npay.kyc_cases x WHERE (x.organization_id,x.agent_id,x.customer_id)=(d.organization_id,d.agent_id,c.id) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) k ON true
 LEFT JOIN LATERAL (SELECT x.* FROM npay.quotes x WHERE (x.organization_id,x.agent_id,x.customer_id,x.case_id,x.beneficiary_id,x.beneficiary_version,x.send_minor)=(d.organization_id,d.agent_id,c.id,k.id,b.id,b.version,amount_) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) q ON true
 LEFT JOIN npay.policies p ON (p.organization_id,p.id)=(q.organization_id,q.policy_id)
 LEFT JOIN npay.consents cn ON (cn.organization_id,cn.agent_id,cn.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.payment_evidence pe ON (pe.organization_id,pe.agent_id,pe.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.transfers t ON (t.organization_id,t.agent_id,t.quote_id)=(q.organization_id,q.agent_id,q.id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND principal.active AND principal.role='agent' AND amount_ BETWEEN 1 AND 999999999999
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_wallet_quote(uuid,uuid,uuid,bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION npay_private.reserve_transfer(tid uuid,k text) RETURNS npay.post_result
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; q npay.quotes; actor uuid; r npay.post_result; snap uuid;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['agent']);PERFORM npay_private.lock_org(t.organization_id);
 r:=npay_private.replay(t.organization_id,actor,k,'reserve',tid);IF r IS NOT NULL THEN RETURN r;END IF;
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid FOR UPDATE;
 SELECT * INTO STRICT q FROM npay.quotes WHERE id=t.quote_id;
 IF t.status<>'PAYMENT_VERIFIED' OR q.expires_at<=clock_timestamp() OR t.created_by<>actor OR NOT EXISTS(
 SELECT FROM npay.agents a JOIN npay.customers c ON c.agent_id=a.id JOIN npay.kyc_cases kc ON kc.customer_id=c.id
 JOIN npay.beneficiaries b ON b.customer_id=c.id JOIN npay.policies p ON p.id=q.policy_id
 WHERE a.id=t.agent_id AND a.status='ACTIVE' AND a.limit_minor>=q.total_minor AND c.id=q.customer_id AND c.consent_at IS NOT NULL
 AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL)
 AND kc.id=q.case_id AND kc.status='APPROVED' AND kc.valid_until>=current_date AND kc.issued_on<=current_date AND kc.verified_at IS NOT NULL AND kc.screening_clear
 AND EXISTS(SELECT FROM npay.principals WHERE id=kc.reviewer_id AND role='compliance' AND active)
 AND NOT EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id AND newer.version>kc.version)
 AND (SELECT count(*) FROM npay.kyc_documents WHERE case_id=kc.id AND quality_pass)=2
 AND npay_private.kyc_effective_check_passed(kc.organization_id,kc.id,'GOVERNMENT')
 AND npay_private.kyc_effective_check_passed(kc.organization_id,kc.id,'AML')
 AND npay_private.kyc_effective_check_passed(kc.organization_id,kc.id,'OCR_REVIEW')
 AND npay_private.kyc_effective_screening_clear(kc.organization_id,kc.id)
 AND b.id=q.beneficiary_id AND b.version=q.beneficiary_version AND b.route=p.route AND p.limit_minor>=q.send_minor
 AND EXISTS(SELECT FROM npay.provider_capabilities pc WHERE pc.organization_id=t.organization_id AND pc.route=p.route AND pc.approved_at<=now())
 AND q.target_currency=CASE p.route WHEN 'BDT_BKASH' THEN 'BDT' ELSE 'PHP' END AND round(q.send_minor*p.rate)=q.receive_minor AND p.fee_minor=q.fee_minor)
 OR NOT EXISTS(SELECT FROM npay.consents WHERE quote_id=q.id AND actor_id=actor)
 OR NOT EXISTS(SELECT FROM npay.payment_evidence pe JOIN npay.principals p ON p.id=pe.actor_id WHERE pe.quote_id=q.id AND pe.verified AND pe.amount_minor=q.total_minor AND p.role IN ('maker','checker') AND p.id<>actor)
 OR EXISTS(SELECT FROM npay.holds WHERE agent_id=t.agent_id AND active AND (transfer_id IS NULL OR transfer_id=tid))
 THEN RAISE check_violation USING MESSAGE='Transfer prerequisites failed';END IF;
 snap:=npay_private.fresh_snapshot(t.organization_id);
 r:=npay_private.move(t.organization_id,actor,tid,'reserve/'||tid,npay_private.account(t.organization_id,'AGENT_AVAILABLE',t.agent_id),npay_private.account(t.organization_id,'AGENT_RESERVED',t.agent_id),q.total_minor,snap);
 INSERT INTO npay.reservations(organization_id,agent_id,transfer_id,journal_id,amount_minor) VALUES(t.organization_id,t.agent_id,tid,r.journal_id,q.total_minor);
 INSERT INTO npay.outbox(organization_id,agent_id,transfer_id,state) VALUES(t.organization_id,t.agent_id,tid,'SUBMIT');
 UPDATE npay.transfers SET status='RESERVED',version=version+1 WHERE id=tid;
 RETURN npay_private.remember(t.organization_id,actor,k,'reserve',tid,r);
END $$;
REVOKE ALL ON FUNCTION npay_private.reserve_transfer(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.reserve_transfer(uuid,text) TO npay_api;

CREATE OR REPLACE FUNCTION npay_private.sandbox_eligible(q npay.quotes, revision_ uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM npay.agents a
    JOIN npay.organizations o ON o.id=a.organization_id
    JOIN npay.customers c ON c.agent_id=a.id AND c.id=q.customer_id
    JOIN npay.kyc_cases k ON k.id=q.case_id AND k.customer_id=c.id
    JOIN npay.beneficiaries b ON b.id=q.beneficiary_id AND b.customer_id=c.id
    JOIN npay.beneficiary_versions v ON v.id=revision_ AND v.beneficiary_id=b.id AND v.revision=b.version
    JOIN npay.policies p ON p.id=q.policy_id AND p.route=b.route
    WHERE a.id=q.agent_id AND a.organization_id=q.organization_id AND a.status='ACTIVE' AND NOT o.frozen
      AND c.consent_at IS NOT NULL AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL)
      AND k.status='APPROVED' AND current_date BETWEEN k.issued_on AND k.valid_until AND k.screening_clear AND k.verified_at IS NOT NULL
      AND EXISTS(SELECT FROM npay.principals WHERE id=k.reviewer_id AND role='compliance' AND active)
      AND NOT EXISTS(SELECT FROM npay.kyc_cases WHERE customer_id=c.id AND version>k.version)
      AND (SELECT count(*) FROM npay.kyc_documents WHERE case_id=k.id AND quality_pass)=2
      AND npay_private.kyc_effective_check_passed(k.organization_id,k.id,'GOVERNMENT')
      AND npay_private.kyc_effective_check_passed(k.organization_id,k.id,'AML')
      AND npay_private.kyc_effective_check_passed(k.organization_id,k.id,'OCR_REVIEW')
      AND npay_private.kyc_effective_screening_clear(k.organization_id,k.id)
      AND v.route=b.route AND b.version=q.beneficiary_version AND q.total_minor<=a.limit_minor AND q.send_minor<=p.limit_minor
      AND q.fee_minor=p.fee_minor AND q.receive_minor=round(q.send_minor*p.rate) AND q.target_currency=left(b.route,3)
      AND NOT EXISTS(SELECT FROM npay.policies WHERE organization_id=o.id AND route=p.route AND version>p.version AND approved_at<=now())
      AND NOT EXISTS(SELECT FROM npay.holds WHERE agent_id=a.id AND active AND transfer_id IS NULL)
      AND NOT EXISTS(SELECT FROM npay.reconciliation_items WHERE organization_id=o.id AND resolved_at IS NULL)
  )
$$;
