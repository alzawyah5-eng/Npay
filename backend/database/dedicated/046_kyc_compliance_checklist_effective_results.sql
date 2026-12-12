-- Use the append-only compliance checklist as the current reviewed result for
-- AML and sanctions. Initial identity-check evidence remains immutable.
CREATE FUNCTION npay_private.kyc_effective_check_passed(org_ uuid,case_ uuid,kind_ text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN kind_='AML' AND EXISTS(SELECT FROM npay.kyc_requirement_review_events e
      WHERE e.organization_id=org_ AND e.case_id=case_ AND e.requirement_key='aml_review')
      THEN (SELECT e.result='PASS' FROM npay.kyc_requirement_review_events e
        WHERE e.organization_id=org_ AND e.case_id=case_ AND e.requirement_key='aml_review'
        ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1)
    ELSE EXISTS(SELECT FROM npay.identity_checks i
      WHERE i.organization_id=org_ AND i.case_id=case_ AND i.kind=kind_ AND i.passed)
  END
$$;

CREATE FUNCTION npay_private.kyc_effective_screening_clear(org_ uuid,case_ uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN EXISTS(SELECT FROM npay.kyc_requirement_review_events e
      WHERE e.organization_id=org_ AND e.case_id=case_ AND e.requirement_key='sanctions_screening')
    THEN (SELECT e.result='PASS' FROM npay.kyc_requirement_review_events e
      WHERE e.organization_id=org_ AND e.case_id=case_ AND e.requirement_key='sanctions_screening'
      ORDER BY e.recorded_at DESC,e.id DESC LIMIT 1)
    ELSE coalesce((SELECT k.screening_clear FROM npay.kyc_cases k
      WHERE k.organization_id=org_ AND k.id=case_),false)
  END
$$;

REVOKE ALL ON FUNCTION npay_private.kyc_effective_check_passed(uuid,uuid,text),
  npay_private.kyc_effective_screening_clear(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.kyc_effective_check_passed(uuid,uuid,text),
  npay_private.kyc_effective_screening_clear(uuid,uuid) TO npay_owner;

-- Make the immutable checklist entries the authoritative latest compliance
-- attestation while retaining the original screening/check evidence unchanged.
CREATE OR REPLACE FUNCTION npay_private.dashboard_kyc(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,decision_ text,reason_ text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases; required_keys text[];
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']); PERFORM npay_private.lock_org(org);
  SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=id_ FOR UPDATE;
  IF decision_ NOT IN ('APPROVED','REJECTED','CHANGES_REQUIRED') OR nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE invalid_parameter_value; END IF;
  IF k.reviewer_id=actor AND k.status=decision_ AND k.version=version_+1 AND EXISTS(SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=id_ AND actor_id=actor AND action=decision_ AND reason=reason_) THEN RETURN decision_; END IF;
  IF k.version IS DISTINCT FROM version_ OR k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW') OR k.submitted_by=actor OR
     EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=k.customer_id AND (n.created_at,n.id)>(k.created_at,k.id)) THEN RAISE check_violation USING MESSAGE='Stale or unauthorized KYC decision'; END IF;
  IF decision_='APPROVED' THEN
    required_keys:=ARRAY['profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence','profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','front_document','back_document','government_id','aml_review','identity_match','sanctions_screening','consent'];
    IF current_setting('npay.customer_phone_verification_required',true)='true' THEN required_keys:=array_append(required_keys,'phone_verification'); END IF;
    IF EXISTS(SELECT FROM unnest(required_keys) req(key) WHERE coalesce((SELECT v.result FROM npay.kyc_requirement_review_events v
      WHERE v.organization_id=org AND v.case_id=id_ AND v.requirement_key=req.key ORDER BY v.recorded_at DESC,v.id DESC LIMIT 1),'PENDING')<>'PASS')
      THEN RAISE check_violation USING MESSAGE='KYC checklist has a mandatory requirement that is not passed'; END IF;
    IF NOT npay_private.kyc_effective_screening_clear(org,id_) OR current_date NOT BETWEEN k.issued_on AND k.valid_until OR
      NOT EXISTS(SELECT FROM npay.customers WHERE id=k.customer_id AND consent_at IS NOT NULL AND
        (coalesce(current_setting('npay.customer_phone_verification_required',true),'false')<>'true' OR phone_verified_at IS NOT NULL)) OR
      NOT EXISTS(SELECT FROM npay.agents WHERE id=k.agent_id AND status='ACTIVE') OR
      (SELECT count(DISTINCT side) FROM npay.kyc_documents WHERE case_id=id_ AND quality_pass)<>2 OR
      NOT npay_private.kyc_effective_check_passed(org,id_,'GOVERNMENT') OR
      NOT npay_private.kyc_effective_check_passed(org,id_,'AML') OR
      NOT npay_private.kyc_effective_check_passed(org,id_,'OCR_REVIEW') OR
      EXISTS(SELECT FROM npay.organizations WHERE id=org AND frozen) OR
      EXISTS(SELECT FROM npay.holds WHERE organization_id=org AND active AND agent_id=k.agent_id)
      THEN RAISE check_violation USING MESSAGE='Independent verification evidence incomplete'; END IF;
  END IF;
  INSERT INTO npay.kyc_decisions(organization_id,agent_id,actor_id,source,digest,case_id,case_version,decision)
   VALUES(org,k.agent_id,actor,'ADMIN_REVIEW',sha256(convert_to(concat_ws('|',k.id,k.version,actor,decision_,reason_),'UTF8')),k.id,k.version,decision_);
  UPDATE npay.kyc_cases SET reviewer_id=actor,status=decision_,version=version+1,
    screening_clear=CASE WHEN decision_='APPROVED' THEN npay_private.kyc_effective_screening_clear(org,id_) ELSE screening_clear END,
    verified_at=CASE WHEN decision_='APPROVED' THEN clock_timestamp() END WHERE id=k.id;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,k.id,decision_,reason_);
  RETURN decision_;
END $$;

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
 WHERE a.id=t.agent_id AND a.status='ACTIVE' AND a.limit_minor>=q.total_minor AND c.id=q.customer_id AND c.consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL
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
      AND c.consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL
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

REVOKE ALL ON FUNCTION npay_private.dashboard_kyc(uuid,bytea,uuid,integer,text,text),
  npay_private.reserve_transfer(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_kyc(uuid,bytea,uuid,integer,text,text) TO npay_api,npay_accounts;
GRANT EXECUTE ON FUNCTION npay_private.reserve_transfer(uuid,text) TO npay_api;
