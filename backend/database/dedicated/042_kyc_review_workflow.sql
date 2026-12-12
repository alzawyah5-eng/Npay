-- Append-only, per-requirement KYC review history and database-enforced decisions.
CREATE TABLE npay.kyc_requirement_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  agent_id uuid NOT NULL,
  case_id uuid NOT NULL,
  requirement_key text NOT NULL CHECK (requirement_key IN (
    'profile_name','profile_phone','profile_emirates_id','profile_nationality',
    'profile_residence','profile_date_of_birth','profile_issue_date','profile_expiry_date',
    'profile_address','profile_occupation','front_document','back_document',
    'government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'
  )),
  result text NOT NULL CHECK (result IN ('PASS','FAIL','REVIEW','CORRECTION_REQUIRED')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 240),
  actor_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  digest bytea NOT NULL CHECK (octet_length(digest)=32),
  FOREIGN KEY (organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE (case_id,idempotency_key,requirement_key)
);
ALTER TABLE npay.kyc_requirement_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_requirement_review_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_requirement_review_events TO npay_owner USING (true) WITH CHECK (true);
CREATE POLICY scoped ON npay.kyc_requirement_review_events TO npay_api,npay_accounts,npay_worker,npay_reconciler,npay_auditor
  USING (npay_private.visible(organization_id,agent_id)) WITH CHECK (false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_requirement_review_events
  FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX kyc_review_events_latest ON npay.kyc_requirement_review_events
  (organization_id,agent_id,case_id,requirement_key,recorded_at DESC,id DESC);
CREATE INDEX kyc_review_events_actor ON npay.kyc_requirement_review_events
  (organization_id,actor_id,recorded_at DESC,id DESC);

CREATE FUNCTION npay_private.dashboard_mobile_review_checklist(
  admin_ uuid, proof_ bytea, case_ uuid, results_ jsonb, reason_ text, idempotency_ uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_agent uuid; item record; normalized jsonb;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  IF idempotency_ IS NULL OR jsonb_typeof(results_)<>'object' OR jsonb_object_length(results_)<>18 OR
     length(btrim(coalesce(reason_,''))) NOT BETWEEN 1 AND 240 OR
     EXISTS (SELECT FROM jsonb_each(results_) e WHERE e.key NOT IN (
       'profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence',
       'profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','profile_occupation',
       'front_document','back_document','government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'
     ) OR jsonb_typeof(e.value)<>'object' OR
       (e.value->>'result') NOT IN ('PASS','FAIL','REVIEW','CORRECTION_REQUIRED') OR
       length(btrim(coalesce(e.value->>'reason',''))) NOT BETWEEN 1 AND 240 OR
       (SELECT count(*) FROM jsonb_object_keys(e.value))<>2)
  THEN RAISE invalid_parameter_value USING MESSAGE='Every KYC requirement needs one valid result and an individual remark'; END IF;
  SELECT agent_id INTO STRICT case_agent FROM npay.kyc_cases WHERE organization_id=org AND id=case_ FOR UPDATE;
  normalized:=results_;
  IF EXISTS (SELECT FROM npay.kyc_requirement_review_events WHERE case_id=case_ AND idempotency_key=idempotency_) THEN
    IF (SELECT count(*) FROM npay.kyc_requirement_review_events WHERE case_id=case_ AND idempotency_key=idempotency_)=18 AND
       NOT EXISTS (
         SELECT FROM jsonb_each(results_) e LEFT JOIN npay.kyc_requirement_review_events old
           ON old.case_id=case_ AND old.idempotency_key=idempotency_ AND old.requirement_key=e.key
          WHERE old.id IS NULL OR old.result<>e.value->>'result' OR old.reason<>btrim(e.value->>'reason') OR old.actor_id<>actor
       ) THEN
      RETURN jsonb_build_object('recorded',true,'replayed',true);
    END IF;
    RAISE unique_violation USING MESSAGE='KYC review idempotency key was reused with different content';
  END IF;
  -- Preserve the established evidence command on its first pass; this records
  -- document access, independent checks and its audit event in the same transaction.
  IF NOT EXISTS (SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=case_ AND action='KYC_EVIDENCE_RECORDED') THEN
    PERFORM npay_private.dashboard_mobile_review_evidence(admin_,proof_,case_,
      results_->'front_document'->>'result'='PASS',results_->'back_document'->>'result'='PASS',
      results_->'government_id'->>'result'='PASS',results_->'aml_review'->>'result'='PASS',
      results_->'identity_match'->>'result'='PASS',results_->'sanctions_screening'->>'result'='PASS',btrim(reason_));
  END IF;
  FOR item IN SELECT key,value FROM jsonb_each(results_) LOOP
    INSERT INTO npay.kyc_requirement_review_events(organization_id,agent_id,case_id,requirement_key,result,reason,actor_id,idempotency_key,digest)
    VALUES(org,case_agent,case_,item.key,item.value->>'result',btrim(item.value->>'reason'),actor,idempotency_,
      sha256(convert_to(concat_ws('|',case_,item.key,item.value->>'result',btrim(item.value->>'reason'),actor,idempotency_),'UTF8')));
  END LOOP;
  RETURN jsonb_build_object('recorded',true,'replayed',false);
END $$;

DROP FUNCTION npay_private.dashboard_kyc_review_state(uuid,uuid[]);
CREATE FUNCTION npay_private.dashboard_kyc_review_state(admin_ uuid,case_ids_ uuid[])
RETURNS TABLE(case_id uuid,results jsonb,correction jsonb,response_case_id uuid,history jsonb,checklist_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT k.id,
   coalesce((SELECT jsonb_object_agg(latest.requirement_key,latest.result) FROM (
     SELECT DISTINCT ON (v.requirement_key) v.requirement_key,v.result FROM npay.kyc_requirement_review_events v
      WHERE v.organization_id=k.organization_id AND v.case_id=k.id ORDER BY v.requirement_key,v.recorded_at DESC,v.id DESC
   ) latest), (SELECT jsonb_object_agg(v.requirement_key,v.result) FROM npay.kyc_requirement_reviews v
      WHERE v.organization_id=k.organization_id AND v.case_id=k.id),'{}'::jsonb),
   coalesce(
     (SELECT jsonb_build_object('id',r.id,'reason',r.reason,'items',coalesce(jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key,'reason',i.item_reason)) FILTER(WHERE i.id IS NOT NULL),'[]'::jsonb))
        FROM npay.kyc_correction_requests r LEFT JOIN npay.kyc_correction_items i ON i.request_id=r.id
       WHERE r.organization_id=k.organization_id AND r.case_id=k.id GROUP BY r.id),
     (SELECT jsonb_build_object('id',r.id,'reason',r.reason,'sourceCaseId',r.case_id,
        'items',coalesce(jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key,'reason',i.item_reason)) FILTER(WHERE i.id IS NOT NULL),'[]'::jsonb))
        FROM npay.kyc_correction_responses x JOIN npay.kyc_correction_requests r ON r.id=x.request_id
        LEFT JOIN npay.kyc_correction_items i ON i.request_id=r.id
       WHERE x.organization_id=k.organization_id AND x.response_case_id=k.id GROUP BY r.id)),
   (SELECT x.response_case_id FROM npay.kyc_correction_responses x JOIN npay.kyc_correction_requests cr ON cr.id=x.request_id
     WHERE cr.organization_id=k.organization_id AND cr.case_id=k.id LIMIT 1),
   coalesce((SELECT jsonb_agg(h.entry ORDER BY h.at DESC,h.id DESC) FROM (
      SELECT v.id,v.recorded_at at,jsonb_build_object('id',v.id,'requirement',v.requirement_key,'result',v.result,'reason',v.reason,
        'reviewedAt',v.recorded_at,'actorId',v.actor_id,'idempotencyKey',v.idempotency_key) entry
        FROM npay.kyc_requirement_review_events v WHERE v.organization_id=k.organization_id AND v.case_id=k.id
      UNION ALL
      SELECT d.id,d.created_at,jsonb_build_object('id',d.id,'requirement','overall_decision','result',d.decision,
        'reason',coalesce(e.reason,''),'reviewedAt',d.created_at,'actorId',d.actor_id)
        FROM npay.kyc_decisions d LEFT JOIN npay_private.dashboard_events e ON e.organization_id=d.organization_id
          AND e.subject_id=d.case_id AND e.actor_id=d.actor_id AND e.action=d.decision
        WHERE d.organization_id=k.organization_id AND d.case_id=k.id
      UNION ALL
      SELECT e.id,e.created_at,jsonb_build_object('id',e.id,'requirement','overall_decision','result',e.action,
        'reason',coalesce(e.reason,''),'reviewedAt',e.created_at,'actorId',e.actor_id)
        FROM npay_private.dashboard_events e WHERE e.organization_id=k.organization_id AND e.subject_id=k.id AND e.action='COMPLIANCE_REVIEW'
   ) h),'[]'::jsonb),
   CASE WHEN EXISTS (SELECT FROM (
          SELECT DISTINCT ON (v.requirement_key) v.requirement_key,v.result FROM npay.kyc_requirement_review_events v
           WHERE v.organization_id=k.organization_id AND v.case_id=k.id ORDER BY v.requirement_key,v.recorded_at DESC,v.id DESC
        ) latest WHERE latest.requirement_key NOT IN ('profile_occupation','phone_verification') AND latest.result IN ('FAIL','REVIEW','CORRECTION_REQUIRED')) THEN 'BLOCKED'
        WHEN NOT EXISTS (SELECT FROM unnest(ARRAY['profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence',
          'profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','front_document','back_document','government_id',
          'aml_review','identity_match','sanctions_screening','consent']) required(key) WHERE coalesce((
            SELECT v.result FROM npay.kyc_requirement_review_events v WHERE v.organization_id=k.organization_id AND v.case_id=k.id AND v.requirement_key=required.key
             ORDER BY v.recorded_at DESC,v.id DESC LIMIT 1),'PENDING')<>'PASS') THEN 'READY_FOR_DECISION'
        ELSE 'PENDING_REVIEW' END
 FROM npay.kyc_cases k WHERE k.organization_id=npay_private.dashboard_org(admin_) AND k.id=ANY(case_ids_)
$$;

CREATE OR REPLACE FUNCTION npay_private.mobile_case_revision_data(account_ uuid,case_ uuid)
RETURNS TABLE(request_id uuid,profile_ciphertext bytea,front_ciphertext bytea,front_digest bytea,back_ciphertext bytea,back_digest bytea,correction_reason text,corrections jsonb,phone_verified boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE registration npay_private.mobile_registrations; k npay.kyc_cases; link npay_private.dashboard_agents;
BEGIN
 IF session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_;
 IF NOT EXISTS(SELECT FROM npay.principals p JOIN npay.agents a ON (a.organization_id,a.id)=(p.organization_id,p.agent_id)
   WHERE p.id=link.principal_id AND p.active AND p.role='agent' AND a.status='ACTIVE') THEN RAISE insufficient_privilege; END IF;
 SELECT kc.* INTO STRICT k FROM npay.kyc_cases kc WHERE kc.organization_id=link.organization_id AND kc.agent_id=link.agent_id AND kc.id=case_ AND kc.status='CHANGES_REQUIRED'
   AND NOT EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=kc.customer_id AND (n.created_at,n.id)>(kc.created_at,kc.id));
 SELECT * INTO STRICT registration FROM npay_private.mobile_registrations WHERE account_id=account_ AND case_id=case_;
 RETURN QUERY SELECT registration.request_id,p.profile_ciphertext,f.ciphertext,f.digest,b.ciphertext,b.digest,r.reason,
   coalesce((SELECT jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key,'reason',i.item_reason) ORDER BY i.item_type,i.item_key)
      FROM npay.kyc_correction_items i WHERE i.request_id=r.id),'[]'::jsonb),c.phone_verified_at IS NOT NULL
 FROM npay_app.mobile_case_profiles p
 JOIN npay.customers c ON c.organization_id=k.organization_id AND c.agent_id=k.agent_id AND c.id=k.customer_id
 JOIN npay.kyc_documents f ON f.organization_id=k.organization_id AND f.agent_id=k.agent_id AND f.case_id=k.id AND f.side='front' AND f.source='NPAY_MOBILE_CAPTURE'
 JOIN npay.kyc_documents b ON b.organization_id=k.organization_id AND b.agent_id=k.agent_id AND b.case_id=k.id AND b.side='back' AND b.source='NPAY_MOBILE_CAPTURE'
 JOIN npay.kyc_correction_requests r ON r.organization_id=k.organization_id AND r.case_id=k.id
 WHERE p.account_id=account_ AND p.request_id=registration.request_id AND p.case_id=k.id;
END $$;

-- Replace the KYC decision command with the same scoped maker/checker rules,
-- plus a hard database check of every required latest checklist result.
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
    IF NOT k.screening_clear OR current_date NOT BETWEEN k.issued_on AND k.valid_until OR
      NOT EXISTS(SELECT FROM npay.customers WHERE id=k.customer_id AND consent_at IS NOT NULL AND
        (coalesce(current_setting('npay.customer_phone_verification_required',true),'false')<>'true' OR phone_verified_at IS NOT NULL)) OR
      NOT EXISTS(SELECT FROM npay.agents WHERE id=k.agent_id AND status='ACTIVE') OR
      (SELECT count(DISTINCT side) FROM npay.kyc_documents WHERE case_id=id_ AND quality_pass)<>2 OR
      (SELECT count(DISTINCT kind) FROM npay.identity_checks WHERE case_id=id_ AND passed)<>3 OR
      EXISTS(SELECT FROM npay.organizations WHERE id=org AND frozen) OR
      EXISTS(SELECT FROM npay.holds WHERE organization_id=org AND active AND agent_id=k.agent_id)
      THEN RAISE check_violation USING MESSAGE='Independent verification evidence incomplete'; END IF;
  END IF;
  INSERT INTO npay.kyc_decisions(organization_id,agent_id,actor_id,source,digest,case_id,case_version,decision)
   VALUES(org,k.agent_id,actor,'ADMIN_REVIEW',sha256(convert_to(concat_ws('|',k.id,k.version,actor,decision_,reason_),'UTF8')),k.id,k.version,decision_);
  UPDATE npay.kyc_cases SET reviewer_id=actor,status=decision_,version=version+1,verified_at=CASE WHEN decision_='APPROVED' THEN clock_timestamp() END WHERE id=k.id;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,k.id,decision_,reason_);
  RETURN decision_;
END $$;

CREATE OR REPLACE FUNCTION npay_private.dashboard_kyc_with_corrections(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,decision_ text,reason_ text,corrections_ jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_row npay.kyc_cases; item record; request_id uuid; payload_digest bytea;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  IF decision_='CHANGES_REQUIRED' THEN
    IF jsonb_typeof(corrections_)<>'array' OR jsonb_array_length(corrections_)<1 OR jsonb_array_length(corrections_)>12 OR
      EXISTS(SELECT FROM jsonb_to_recordset(corrections_) x(item_type text,item_key text,item_reason text) WHERE
       NOT ((x.item_type='PROFILE_FIELD' AND x.item_key IN ('name','phone','emiratesId','nationality','residence','dateOfBirth','issueDate','expiryDate','address','occupation')) OR
            (x.item_type='DOCUMENT_SIDE' AND x.item_key IN ('front','back'))) OR length(btrim(coalesce(x.item_reason,''))) NOT BETWEEN 1 AND 240) OR
      (SELECT count(*) FROM jsonb_to_recordset(corrections_) x(item_type text,item_key text,item_reason text)) <>
      (SELECT count(DISTINCT (x.item_type,x.item_key)) FROM jsonb_to_recordset(corrections_) x(item_type text,item_key text,item_reason text))
      THEN RAISE invalid_parameter_value USING MESSAGE='Select exact correction items and give each a reason'; END IF;
  ELSIF coalesce(jsonb_array_length(corrections_),0)<>0 THEN RAISE invalid_parameter_value; END IF;
  IF decision_='CHANGES_REQUIRED' AND EXISTS (
    SELECT FROM (
      SELECT DISTINCT ON (v.requirement_key) v.requirement_key,v.result FROM npay.kyc_requirement_review_events v
       WHERE v.organization_id=org AND v.case_id=id_ ORDER BY v.requirement_key,v.recorded_at DESC,v.id DESC
    ) latest WHERE latest.result='CORRECTION_REQUIRED' AND NOT EXISTS (
      SELECT FROM jsonb_to_recordset(corrections_) x(item_type text,item_key text,item_reason text)
       WHERE x.item_type=CASE WHEN latest.requirement_key LIKE 'profile_%' THEN 'PROFILE_FIELD' ELSE 'DOCUMENT_SIDE' END
         AND x.item_key=CASE latest.requirement_key
           WHEN 'profile_name' THEN 'name' WHEN 'profile_phone' THEN 'phone' WHEN 'profile_emirates_id' THEN 'emiratesId'
           WHEN 'profile_nationality' THEN 'nationality' WHEN 'profile_residence' THEN 'residence' WHEN 'profile_date_of_birth' THEN 'dateOfBirth'
           WHEN 'profile_issue_date' THEN 'issueDate' WHEN 'profile_expiry_date' THEN 'expiryDate' WHEN 'profile_address' THEN 'address'
           WHEN 'profile_occupation' THEN 'occupation' WHEN 'front_document' THEN 'front' WHEN 'back_document' THEN 'back' ELSE '' END
    )) THEN RAISE check_violation USING MESSAGE='Every requirement marked for correction must be included in the exact correction request'; END IF;
  SELECT * INTO STRICT case_row FROM npay.kyc_cases WHERE organization_id=org AND id=id_;
  payload_digest:=sha256(convert_to(corrections_::text,'UTF8'));
  IF decision_='CHANGES_REQUIRED' AND EXISTS(SELECT FROM npay.kyc_correction_requests WHERE case_id=id_) THEN
    SELECT id INTO request_id FROM npay.kyc_correction_requests WHERE case_id=id_ AND digest=sha256(convert_to(concat_ws('|',id_,version_,actor,btrim(reason_),encode(payload_digest,'hex')),'UTF8'));
    IF request_id IS NULL THEN RAISE unique_violation USING MESSAGE='A different correction request already exists for this case'; END IF;
    RETURN npay_private.dashboard_kyc(admin_,proof_,id_,version_,decision_,reason_);
  END IF;
  PERFORM npay_private.dashboard_kyc(admin_,proof_,id_,version_,decision_,reason_);
  IF decision_='CHANGES_REQUIRED' THEN
    INSERT INTO npay.kyc_correction_requests(organization_id,agent_id,case_id,case_version,actor_id,reason,digest)
    VALUES(org,case_row.agent_id,id_,case_row.version,actor,btrim(reason_),sha256(convert_to(concat_ws('|',id_,case_row.version,actor,btrim(reason_),encode(payload_digest,'hex')),'UTF8'))) RETURNING id INTO request_id;
    FOR item IN SELECT item_type,item_key,item_reason FROM jsonb_to_recordset(corrections_) x(item_type text,item_key text,item_reason text) LOOP
      INSERT INTO npay.kyc_correction_items(organization_id,agent_id,request_id,item_type,item_key,item_reason)
      VALUES(org,case_row.agent_id,request_id,item.item_type,item.item_key,btrim(item.item_reason));
    END LOOP;
  END IF;
  RETURN decision_;
END $$;

CREATE FUNCTION npay_private.dashboard_kyc_mark_review(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,reason_ text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']); PERFORM npay_private.lock_org(org);
 SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=id_ FOR UPDATE;
 IF k.version<>version_ OR k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW') OR k.submitted_by=actor OR length(btrim(coalesce(reason_,''))) NOT BETWEEN 1 AND 240 THEN RAISE check_violation USING MESSAGE='Stale or unauthorized KYC review status'; END IF;
 UPDATE npay.kyc_cases SET status='COMPLIANCE_REVIEW',reviewer_id=actor,version=version+1 WHERE id=id_;
 INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,id_,'COMPLIANCE_REVIEW',btrim(reason_));
 RETURN 'COMPLIANCE_REVIEW';
END $$;

REVOKE ALL ON npay.kyc_requirement_review_events FROM PUBLIC,npay_api,npay_accounts,npay_worker,npay_reconciler,npay_auditor;
REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text,uuid),
 npay_private.dashboard_kyc_review_state(uuid,uuid[]),npay_private.dashboard_kyc_mark_review(uuid,bytea,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text,uuid),
 npay_private.dashboard_kyc_review_state(uuid,uuid[]),npay_private.dashboard_kyc_mark_review(uuid,bytea,uuid,integer,text)
 TO npay_api,npay_accounts;
