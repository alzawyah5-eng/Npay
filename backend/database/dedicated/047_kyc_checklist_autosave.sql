-- Save one compliance checklist result as an immutable, idempotent review event.
-- This command deliberately does not finalize document or independent-check evidence;
-- the existing full evidence command does that when the reviewer records a decision.
CREATE FUNCTION npay_private.dashboard_mobile_review_requirement(
  admin_ uuid, proof_ bytea, case_ uuid, requirement_ text,
  result_ text, reason_ text, idempotency_ uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; case_agent uuid; old npay.kyc_requirement_review_events;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  PERFORM npay_private.lock_org(org);
  IF requirement_ NOT IN (
    'profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence',
    'profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','profile_occupation',
    'front_document','back_document','government_id','aml_review','identity_match','sanctions_screening',
    'phone_verification','consent'
  ) OR result_ NOT IN ('PASS','FAIL','REVIEW','CORRECTION_REQUIRED') OR idempotency_ IS NULL OR
     length(btrim(coalesce(reason_,''))) NOT BETWEEN 1 AND 240 THEN
    RAISE invalid_parameter_value USING MESSAGE='Invalid KYC checklist result.';
  END IF;
  SELECT agent_id INTO STRICT case_agent FROM npay.kyc_cases
   WHERE organization_id=org AND id=case_ AND status IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW') FOR UPDATE;
  SELECT * INTO old FROM npay.kyc_requirement_review_events
   WHERE case_id=case_ AND idempotency_key=idempotency_ AND requirement_key=requirement_;
  IF FOUND THEN
    IF old.result=result_ AND old.reason=btrim(reason_) AND old.actor_id=actor THEN
      RETURN jsonb_build_object('recorded',true,'replayed',true);
    END IF;
    RAISE unique_violation USING MESSAGE='KYC review idempotency key was reused with different content';
  END IF;
  INSERT INTO npay.kyc_requirement_review_events(
    organization_id,agent_id,case_id,requirement_key,result,reason,actor_id,idempotency_key,digest
  ) VALUES (
    org,case_agent,case_,requirement_,result_,btrim(reason_),actor,idempotency_,
    sha256(convert_to(concat_ws('|',case_,requirement_,result_,btrim(reason_),actor,idempotency_),'UTF8'))
  );
  RETURN jsonb_build_object('recorded',true,'replayed',false);
END $$;

REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_review_requirement(uuid,bytea,uuid,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_mobile_review_requirement(uuid,bytea,uuid,text,text,text,uuid) TO npay_api,npay_accounts;
