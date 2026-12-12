CREATE TABLE npay.kyc_requirement_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  agent_id uuid NOT NULL,
  case_id uuid NOT NULL,
  requirement_key text NOT NULL CHECK(requirement_key IN ('front_document','back_document','government_id','aml_review','identity_match','sanctions_screening')),
  result text NOT NULL CHECK(result IN ('PASS','FAIL','REVIEW')),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 240),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(case_id,requirement_key)
);
ALTER TABLE npay.kyc_requirement_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_requirement_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_requirement_reviews TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_requirement_reviews TO npay_api,npay_worker,npay_reconciler,npay_auditor
  USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_requirement_reviews FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX kyc_review_case_time ON npay.kyc_requirement_reviews(organization_id,agent_id,case_id,recorded_at,id);

CREATE TABLE npay.kyc_correction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  agent_id uuid NOT NULL,
  case_id uuid NOT NULL,
  case_version integer NOT NULL CHECK(case_version>0),
  actor_id uuid NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(case_id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.kyc_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_correction_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_correction_requests TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_correction_requests TO npay_api,npay_worker,npay_reconciler,npay_auditor
  USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_correction_requests FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX kyc_correction_queue ON npay.kyc_correction_requests(organization_id,created_at DESC,id DESC);

CREATE TABLE npay.kyc_correction_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  agent_id uuid NOT NULL,
  request_id uuid NOT NULL,
  item_type text NOT NULL CHECK(item_type IN ('PROFILE_FIELD','DOCUMENT_SIDE')),
  item_key text NOT NULL CHECK(
    (item_type='PROFILE_FIELD' AND item_key IN ('name','phone','emiratesId','nationality','residence','dateOfBirth','issueDate','expiryDate','address','occupation')) OR
    (item_type='DOCUMENT_SIDE' AND item_key IN ('front','back'))),
  item_reason text CHECK(item_reason IS NULL OR length(btrim(item_reason))<=240),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,request_id) REFERENCES npay.kyc_correction_requests(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(request_id,item_type,item_key)
);
ALTER TABLE npay.kyc_correction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_correction_items FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_correction_items TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_correction_items TO npay_api,npay_worker,npay_reconciler,npay_auditor
  USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_correction_items FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX kyc_correction_items_request ON npay.kyc_correction_items(request_id,item_type,item_key);

CREATE TABLE npay.kyc_correction_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  agent_id uuid NOT NULL,
  request_id uuid NOT NULL REFERENCES npay.kyc_correction_requests(id) ON DELETE RESTRICT,
  response_case_id uuid NOT NULL,
  submitted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(request_id),
  UNIQUE(organization_id,agent_id,request_id),
  UNIQUE(response_case_id),
  FOREIGN KEY(organization_id,agent_id,response_case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,request_id) REFERENCES npay.kyc_correction_requests(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,submitted_by) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.kyc_correction_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_correction_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_correction_responses TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_correction_responses TO npay_api,npay_worker,npay_reconciler,npay_auditor
  USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_correction_responses FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX kyc_correction_response_case ON npay.kyc_correction_responses(organization_id,response_case_id);

CREATE FUNCTION npay_private.link_kyc_correction_response() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_case npay.kyc_cases; correction npay.kyc_correction_requests;
BEGIN
  SELECT * INTO current_case FROM npay.kyc_cases WHERE id=NEW.case_id;
  SELECT r.* INTO correction FROM npay.kyc_correction_requests r
    JOIN npay.kyc_cases prior ON (prior.organization_id,prior.agent_id,prior.id)=(r.organization_id,r.agent_id,r.case_id)
   WHERE prior.organization_id=current_case.organization_id AND prior.agent_id=current_case.agent_id
     AND prior.customer_id=current_case.customer_id AND prior.status='CHANGES_REQUIRED'
     AND (prior.created_at,prior.id)<(current_case.created_at,current_case.id)
     AND NOT EXISTS(SELECT FROM npay.kyc_correction_responses x WHERE x.request_id=r.id)
   ORDER BY prior.created_at DESC,prior.id DESC LIMIT 1;
  IF correction.id IS NOT NULL THEN
    INSERT INTO npay.kyc_correction_responses(organization_id,agent_id,request_id,response_case_id,submitted_by,digest)
    VALUES(current_case.organization_id,current_case.agent_id,correction.id,current_case.id,current_case.submitted_by,
      sha256(convert_to(concat_ws('|',correction.id,current_case.id,current_case.submitted_by),'UTF8')))
    ON CONFLICT(request_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER link_mobile_kyc_correction AFTER INSERT ON npay_private.mobile_registrations
  FOR EACH ROW EXECUTE FUNCTION npay_private.link_kyc_correction_response();

CREATE FUNCTION npay_private.dashboard_mobile_review_checklist(admin_ uuid,proof_ bytea,case_ uuid,results_ jsonb,reason_ text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_agent uuid; item record;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  IF jsonb_typeof(results_)<>'object' OR jsonb_object_length(results_)<>6 OR
     EXISTS(SELECT FROM jsonb_each_text(results_) e WHERE e.key NOT IN ('front_document','back_document','government_id','aml_review','identity_match','sanctions_screening') OR e.value NOT IN ('PASS','FAIL','REVIEW')) OR
     nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE invalid_parameter_value; END IF;
  SELECT agent_id INTO STRICT case_agent FROM npay.kyc_cases WHERE organization_id=org AND id=case_;
  IF EXISTS(SELECT FROM npay.kyc_requirement_reviews WHERE organization_id=org AND case_id=case_) THEN
    IF (SELECT count(*) FROM npay.kyc_requirement_reviews WHERE organization_id=org AND case_id=case_)=6 AND
       NOT EXISTS(SELECT FROM jsonb_each_text(results_) e LEFT JOIN npay.kyc_requirement_reviews v
         ON v.organization_id=org AND v.case_id=case_ AND v.requirement_key=e.key
         WHERE v.result IS DISTINCT FROM e.value OR v.actor_id IS DISTINCT FROM actor OR v.reason IS DISTINCT FROM btrim(reason_))
      THEN RETURN; END IF;
    RAISE unique_violation USING MESSAGE='Compliance checklist already recorded with different results';
  END IF;
  IF EXISTS(SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=case_ AND action='KYC_EVIDENCE_RECORDED')
    THEN RAISE check_violation USING MESSAGE='Legacy compliance evidence is immutable; request a new customer revision to reassess it'; END IF;
  PERFORM npay_private.dashboard_mobile_review_evidence(admin_,proof_,case_,
    results_->>'front_document'='PASS',results_->>'back_document'='PASS',results_->>'government_id'='PASS',
    results_->>'aml_review'='PASS',results_->>'identity_match'='PASS',results_->>'sanctions_screening'='PASS',reason_);
  FOR item IN SELECT key,value FROM jsonb_each_text(results_) LOOP
    INSERT INTO npay.kyc_requirement_reviews(organization_id,agent_id,case_id,requirement_key,result,reason,actor_id,digest)
    VALUES(org,case_agent,case_,item.key,item.value,btrim(reason_),actor,
      sha256(convert_to(concat_ws('|',case_,item.key,item.value,actor,btrim(reason_)),'UTF8')))
    ON CONFLICT(case_id,requirement_key) DO NOTHING;
  END LOOP;
END $$;

CREATE FUNCTION npay_private.dashboard_kyc_with_corrections(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,decision_ text,reason_ text,corrections_ jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_row npay.kyc_cases; item record; request_id uuid; payload_digest bytea;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  IF decision_='CHANGES_REQUIRED' THEN
    IF jsonb_typeof(corrections_)<>'array' OR jsonb_array_length(corrections_)<1 OR jsonb_array_length(corrections_)>12 OR
       EXISTS(SELECT FROM jsonb_to_recordset(corrections_) AS x(item_type text,item_key text)
         WHERE NOT ((x.item_type='PROFILE_FIELD' AND x.item_key IN ('name','phone','emiratesId','nationality','residence','dateOfBirth','issueDate','expiryDate','address','occupation')) OR
                    (x.item_type='DOCUMENT_SIDE' AND x.item_key IN ('front','back')))) OR
       (SELECT count(*) FROM jsonb_to_recordset(corrections_) AS x(item_type text,item_key text)) <>
       (SELECT count(DISTINCT (x.item_type,x.item_key)) FROM jsonb_to_recordset(corrections_) AS x(item_type text,item_key text))
      THEN RAISE invalid_parameter_value USING MESSAGE='Select at least one valid field or document side for correction'; END IF;
  ELSIF coalesce(jsonb_array_length(corrections_),0)<>0 THEN RAISE invalid_parameter_value; END IF;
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
      VALUES(org,case_row.agent_id,id_,case_row.version,actor,btrim(reason_),
        sha256(convert_to(concat_ws('|',id_,case_row.version,actor,btrim(reason_),encode(payload_digest,'hex')),'UTF8')))
      RETURNING id INTO request_id;
    FOR item IN SELECT item_type,item_key FROM jsonb_to_recordset(corrections_) AS x(item_type text,item_key text) LOOP
      INSERT INTO npay.kyc_correction_items(organization_id,agent_id,request_id,item_type,item_key)
      VALUES(org,case_row.agent_id,request_id,item.item_type,item.item_key);
    END LOOP;
  END IF;
  RETURN decision_;
END $$;

CREATE FUNCTION npay_private.dashboard_kyc_review_state(admin_ uuid,case_ids_ uuid[])
RETURNS TABLE(case_id uuid,results jsonb,correction jsonb,response_case_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT k.id,
   coalesce((SELECT jsonb_object_agg(v.requirement_key,v.result) FROM npay.kyc_requirement_reviews v WHERE v.organization_id=k.organization_id AND v.case_id=k.id),'{}'::jsonb),
   coalesce(
     (SELECT jsonb_build_object('id',r.id,'reason',r.reason,'items',coalesce(jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key)) FILTER(WHERE i.id IS NOT NULL),'[]'::jsonb))
        FROM npay.kyc_correction_requests r LEFT JOIN npay.kyc_correction_items i ON i.request_id=r.id
       WHERE r.organization_id=k.organization_id AND r.case_id=k.id GROUP BY r.id),
     (SELECT jsonb_build_object('id',r.id,'reason',r.reason,'sourceCaseId',r.case_id,
        'items',coalesce(jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key)) FILTER(WHERE i.id IS NOT NULL),'[]'::jsonb))
        FROM npay.kyc_correction_responses x JOIN npay.kyc_correction_requests r ON r.id=x.request_id
        LEFT JOIN npay.kyc_correction_items i ON i.request_id=r.id
       WHERE x.organization_id=k.organization_id AND x.response_case_id=k.id GROUP BY r.id)
   ),
   (SELECT x.response_case_id FROM npay.kyc_correction_responses x JOIN npay.kyc_correction_requests cr ON cr.id=x.request_id
     WHERE cr.organization_id=k.organization_id AND cr.case_id=k.id LIMIT 1)
 FROM npay.kyc_cases k WHERE k.organization_id=npay_private.dashboard_org(admin_) AND k.id=ANY(case_ids_)
$$;

CREATE FUNCTION npay_private.mobile_case_revision_data(account_ uuid,case_ uuid)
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
 RETURN QUERY SELECT registration.request_id,p.profile_ciphertext,
   f.ciphertext,f.digest,b.ciphertext,b.digest,r.reason,
   coalesce((SELECT jsonb_agg(jsonb_build_object('type',i.item_type,'key',i.item_key) ORDER BY i.item_type,i.item_key)
      FROM npay.kyc_correction_items i WHERE i.request_id=r.id),'[]'::jsonb),
   c.phone_verified_at IS NOT NULL
 FROM npay_app.mobile_case_profiles p
 JOIN npay.customers c ON c.organization_id=k.organization_id AND c.agent_id=k.agent_id AND c.id=k.customer_id
 JOIN npay.kyc_documents f ON f.organization_id=k.organization_id AND f.agent_id=k.agent_id AND f.case_id=k.id AND f.side='front' AND f.source='NPAY_MOBILE_CAPTURE'
 JOIN npay.kyc_documents b ON b.organization_id=k.organization_id AND b.agent_id=k.agent_id AND b.case_id=k.id AND b.side='back' AND b.source='NPAY_MOBILE_CAPTURE'
 JOIN npay.kyc_correction_requests r ON r.organization_id=k.organization_id AND r.case_id=k.id
 WHERE p.account_id=account_ AND p.request_id=registration.request_id AND p.case_id=case_;
END $$;

REVOKE ALL ON FUNCTION npay_private.link_kyc_correction_response(),
 npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text),
 npay_private.dashboard_kyc_with_corrections(uuid,bytea,uuid,integer,text,text,jsonb),
 npay_private.dashboard_kyc_review_state(uuid,uuid[]),
 npay_private.mobile_case_revision_data(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text),
 npay_private.dashboard_kyc_with_corrections(uuid,bytea,uuid,integer,text,text,jsonb),
 npay_private.dashboard_kyc_review_state(uuid,uuid[]) TO npay_api;
GRANT EXECUTE ON FUNCTION npay_private.mobile_case_revision_data(uuid,uuid) TO npay_accounts;
