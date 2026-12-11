-- Permit real customer KYC submissions while phone verification is temporarily disabled.
-- Phone verification is stored as pending (NULL) and remains a hard transfer eligibility gate
-- in migrations 006, 014 and 028. Re-enabling the API OTP switch records verified phones again.

DROP FUNCTION npay_private.mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid);

CREATE FUNCTION npay_private.mobile_register_customer(account_ uuid,request_ uuid,digest_ bytea,id_hmac_ bytea,
  profile_ bytea,phone_ bytea,front_ bytea,back_ bytea,front_digest_ bytea,back_digest_ bytea,
  dob_ date,issued_ date,expiry_ date,revise_ uuid,phone_verified_ boolean)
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
 IF FOUND THEN IF old.digest IS DISTINCT FROM digest_ THEN RAISE unique_violation; END IF; RETURN old.case_id; END IF;
 IF revise_ IS NULL THEN
   INSERT INTO npay.customers(organization_id,agent_id,uin,actor_id,encrypted_profile,key_version,dedup_version,identifier_hmac,phone_verified_at,consent_at)
    VALUES(link.organization_id,link.agent_id,gen_random_uuid(),link.principal_id,profile_,1,1,id_hmac_,
      CASE WHEN phone_verified_ THEN clock_timestamp() END,clock_timestamp()) RETURNING id INTO customer_;
 ELSE
   SELECT * INTO STRICT previous_ FROM npay.kyc_cases WHERE (organization_id,agent_id,id)=(link.organization_id,link.agent_id,revise_);
   IF previous_.status<>'CHANGES_REQUIRED' OR EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=previous_.customer_id AND (n.created_at,n.id)>(previous_.created_at,previous_.id))
     THEN RAISE check_violation; END IF;
   customer_:=previous_.customer_id;
   UPDATE npay.customers SET encrypted_profile=profile_,identifier_hmac=id_hmac_,version=version+1,
    phone_verified_at=CASE WHEN phone_verified_ THEN clock_timestamp() END,consent_at=clock_timestamp()
    WHERE id=customer_ AND organization_id=link.organization_id AND agent_id=link.agent_id;
   IF NOT FOUND THEN RAISE check_violation; END IF;
 END IF;
 INSERT INTO npay.customer_contacts(organization_id,actor_id,agent_id,source,digest,customer_id,kind,ciphertext,key_version,verified_at)
  VALUES(link.organization_id,link.principal_id,link.agent_id,
    CASE WHEN phone_verified_ THEN 'NPAY_MOBILE_SMS_OTP' ELSE 'NPAY_MOBILE_AGENT_RECORDED' END,
    sha256(phone_),customer_,'PHONE',phone_,1,CASE WHEN phone_verified_ THEN clock_timestamp() END);
 INSERT INTO npay.kyc_cases(organization_id,agent_id,customer_id,dob,issued_on,valid_until,status,submitted_by)
  VALUES(link.organization_id,link.agent_id,customer_,dob_,issued_,expiry_,'COMPLIANCE_REVIEW',link.principal_id) RETURNING id INTO result_;
 INSERT INTO npay.customer_onboarding_consents(organization_id,agent_id,customer_id,case_id,actor_id,consent_version,source,digest)
  VALUES(link.organization_id,link.agent_id,customer_,result_,link.principal_id,'CUSTOMER_ONBOARDING_V1','AGENT_RECORDED_CONSENT',
   sha256(convert_to(concat_ws('|',result_,customer_,link.principal_id,'CUSTOMER_ONBOARDING_V1'),'UTF8')));
 INSERT INTO npay.kyc_documents(organization_id,agent_id,case_id,side,ciphertext,quality_pass,key_version,actor_id,source,digest)
  VALUES(link.organization_id,link.agent_id,result_,'front',front_,false,1,link.principal_id,'NPAY_MOBILE_CAPTURE',front_digest_),
        (link.organization_id,link.agent_id,result_,'back',back_,false,1,link.principal_id,'NPAY_MOBILE_CAPTURE',back_digest_);
 INSERT INTO npay_private.mobile_registrations VALUES(account_,request_,digest_,result_);
 RETURN result_;
END $$;
REVOKE ALL ON FUNCTION npay_private.mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean) FROM PUBLIC;

-- KYC identity review may finish while a phone is pending. All transfer and wallet quote
-- functions still require phone_verified_at, so approval here does not authorize a transfer.
CREATE OR REPLACE FUNCTION npay_private.dashboard_kyc(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,decision_ text,reason_ text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  PERFORM npay_private.lock_org(org);
  SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=id_ FOR UPDATE;
  IF decision_ NOT IN ('APPROVED','REJECTED','CHANGES_REQUIRED') OR decision_ IS NULL OR
     nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE invalid_parameter_value; END IF;
  IF k.reviewer_id=actor AND k.status=decision_ AND k.version=version_+1 AND EXISTS(
    SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=id_ AND actor_id=actor AND action=decision_ AND reason=reason_) THEN RETURN decision_; END IF;
  IF k.version IS DISTINCT FROM version_ OR k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW')
    OR k.submitted_by=actor OR EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=k.customer_id AND (n.created_at,n.id)>(k.created_at,k.id))
    THEN RAISE check_violation; END IF;
  IF decision_='APPROVED' AND (NOT k.screening_clear OR current_date NOT BETWEEN k.issued_on AND k.valid_until
    OR NOT EXISTS(SELECT FROM npay.customers WHERE id=k.customer_id AND consent_at IS NOT NULL)
    OR NOT EXISTS(SELECT FROM npay.agents WHERE id=k.agent_id AND status='ACTIVE')
    OR (SELECT count(DISTINCT side) FROM npay.kyc_documents WHERE case_id=id_ AND quality_pass)<>2
    OR (SELECT count(DISTINCT kind) FROM npay.identity_checks WHERE case_id=id_ AND passed)<>3
    OR EXISTS(SELECT FROM npay.organizations WHERE id=org AND frozen)
    OR EXISTS(SELECT FROM npay.holds WHERE organization_id=org AND active AND agent_id=k.agent_id))
    THEN RAISE check_violation USING MESSAGE='Independent verification evidence incomplete'; END IF;
  INSERT INTO npay.kyc_decisions(organization_id,agent_id,actor_id,source,digest,case_id,case_version,decision)
    VALUES(org,k.agent_id,actor,'ADMIN_REVIEW',sha256(convert_to(concat_ws('|',k.id,k.version,actor,decision_,reason_),'UTF8')),k.id,k.version,decision_);
  UPDATE npay.kyc_cases SET reviewer_id=actor,status=decision_,version=version+1,
    verified_at=CASE WHEN decision_='APPROVED' THEN clock_timestamp() END WHERE id=k.id;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,k.id,decision_,reason_);
  RETURN decision_;
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_kyc(uuid,bytea,uuid,integer,text,text) FROM PUBLIC;
