-- PostgreSQL has jsonb_object_keys but no jsonb_object_length. Validate each
-- shape in ordered stages so non-object attacker input cannot reach key scans.
CREATE OR REPLACE FUNCTION npay_private.dashboard_mobile_review_checklist(
  admin_ uuid, proof_ bytea, case_ uuid, results_ jsonb, reason_ text, idempotency_ uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_agent uuid; item record; key_count integer; required_keys text[]:=ARRAY[
  'profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence','profile_date_of_birth',
  'profile_issue_date','profile_expiry_date','profile_address','profile_occupation','front_document','back_document',
  'government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'
];
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  IF idempotency_ IS NULL OR jsonb_typeof(results_) IS DISTINCT FROM 'object' OR length(btrim(coalesce(reason_,''))) NOT BETWEEN 1 AND 240 THEN
    RAISE invalid_parameter_value USING MESSAGE='Every KYC requirement needs one valid result and an individual remark';
  END IF;
  SELECT count(*) INTO key_count FROM jsonb_object_keys(results_);
  IF key_count<>cardinality(required_keys) OR
     EXISTS(SELECT FROM unnest(required_keys) k WHERE NOT results_ ? k) OR
     EXISTS(SELECT FROM jsonb_object_keys(results_) k WHERE NOT k=ANY(required_keys)) THEN
    RAISE invalid_parameter_value USING MESSAGE='Every KYC requirement must be reviewed exactly once';
  END IF;
  FOR item IN SELECT key,value FROM jsonb_each(results_) LOOP
    IF jsonb_typeof(item.value) IS DISTINCT FROM 'object' THEN
      RAISE invalid_parameter_value USING MESSAGE='Every KYC requirement needs one valid result and an individual remark';
    END IF;
    SELECT count(*) INTO key_count FROM jsonb_object_keys(item.value);
    IF key_count<>2 OR (item.value->>'result') NOT IN ('PASS','FAIL','REVIEW','CORRECTION_REQUIRED') OR
       length(btrim(coalesce(item.value->>'reason',''))) NOT BETWEEN 1 AND 240 THEN
      RAISE invalid_parameter_value USING MESSAGE='Every KYC requirement needs one valid result and an individual remark';
    END IF;
  END LOOP;
  SELECT agent_id INTO STRICT case_agent FROM npay.kyc_cases WHERE organization_id=org AND id=case_ FOR UPDATE;
  IF EXISTS(SELECT FROM npay.kyc_requirement_review_events WHERE case_id=case_ AND idempotency_key=idempotency_) THEN
    IF (SELECT count(*) FROM npay.kyc_requirement_review_events WHERE case_id=case_ AND idempotency_key=idempotency_)=cardinality(required_keys) AND
       NOT EXISTS(SELECT FROM jsonb_each(results_) e LEFT JOIN npay.kyc_requirement_review_events old
         ON old.case_id=case_ AND old.idempotency_key=idempotency_ AND old.requirement_key=e.key
        WHERE old.id IS NULL OR old.result<>e.value->>'result' OR old.reason<>btrim(e.value->>'reason') OR old.actor_id<>actor) THEN
      RETURN jsonb_build_object('recorded',true,'replayed',true);
    END IF;
    RAISE unique_violation USING MESSAGE='KYC review idempotency key was reused with different content';
  END IF;
  IF NOT EXISTS(SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=case_ AND action='KYC_EVIDENCE_RECORDED') THEN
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

REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text,uuid) TO npay_api,npay_accounts;
