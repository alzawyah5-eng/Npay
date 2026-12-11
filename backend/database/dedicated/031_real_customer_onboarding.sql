-- Real mobile onboarding records. The API verifies the customer's SMS challenge before
-- invoking this function and seals every PII/document payload with its field context.
DROP FUNCTION npay_private.mobile_register_fixture(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid);
CREATE OR REPLACE FUNCTION npay_private.mobile_register_customer(account_ uuid,request_ uuid,digest_ bytea,id_hmac_ bytea,
  profile_ bytea,phone_ bytea,front_ bytea,back_ bytea,front_digest_ bytea,back_digest_ bytea,
  dob_ date,issued_ date,expiry_ date,revise_ uuid)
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
    VALUES(link.organization_id,link.agent_id,gen_random_uuid(),link.principal_id,profile_,1,1,id_hmac_,clock_timestamp(),clock_timestamp()) RETURNING id INTO customer_;
 ELSE
   SELECT * INTO STRICT previous_ FROM npay.kyc_cases WHERE (organization_id,agent_id,id)=(link.organization_id,link.agent_id,revise_);
   IF previous_.status<>'CHANGES_REQUIRED' OR EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=previous_.customer_id AND (n.created_at,n.id)>(previous_.created_at,previous_.id))
     THEN RAISE check_violation; END IF;
   customer_:=previous_.customer_id;
   UPDATE npay.customers SET encrypted_profile=profile_,identifier_hmac=id_hmac_,version=version+1,
    phone_verified_at=clock_timestamp(),consent_at=clock_timestamp()
    WHERE id=customer_ AND organization_id=link.organization_id AND agent_id=link.agent_id;
   IF NOT FOUND THEN RAISE check_violation; END IF;
 END IF;
 INSERT INTO npay.customer_contacts(organization_id,actor_id,agent_id,source,digest,customer_id,kind,ciphertext,key_version,verified_at)
  VALUES(link.organization_id,link.principal_id,link.agent_id,'NPAY_MOBILE_SMS_OTP',sha256(phone_),customer_,'PHONE',phone_,1,clock_timestamp());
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
REVOKE ALL ON FUNCTION npay_private.mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid) FROM PUBLIC;

CREATE TABLE npay.kyc_document_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES npay.organizations ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), agent_id uuid NOT NULL, case_id uuid NOT NULL,
 document_id uuid NOT NULL, actor_id uuid NOT NULL, passed boolean NOT NULL, source text NOT NULL,
 digest bytea NOT NULL CHECK(octet_length(digest)=32), UNIQUE(case_id,document_id),
 FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,agent_id,document_id) REFERENCES npay.kyc_documents(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.kyc_document_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_document_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_document_reviews TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_document_reviews TO npay_api,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_document_reviews FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.customer_onboarding_consents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES npay.organizations ON DELETE RESTRICT,
 customer_id uuid NOT NULL, case_id uuid NOT NULL, agent_id uuid NOT NULL, actor_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), consent_version text NOT NULL,
 source text NOT NULL, digest bytea NOT NULL CHECK(octet_length(digest)=32),
 FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
 UNIQUE(case_id)
);
ALTER TABLE npay.customer_onboarding_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.customer_onboarding_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.customer_onboarding_consents TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.customer_onboarding_consents TO npay_api,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(false);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.customer_onboarding_consents FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE OR REPLACE FUNCTION npay_private.mobile_case_detail(account_ uuid, case_ uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('status',k.status,'revisionAvailable',k.status='CHANGES_REQUIRED' AND m.request_id IS NOT NULL,
  'decisionReason',(SELECT e.reason FROM npay_private.dashboard_events e WHERE e.organization_id=k.organization_id AND
    e.subject_id=k.id AND e.action IN ('APPROVED','CHANGES_REQUIRED','REJECTED') ORDER BY e.created_at DESC,e.id DESC LIMIT 1),
  'documentSides',ARRAY(SELECT side FROM npay.kyc_documents WHERE organization_id=k.organization_id AND case_id=k.id ORDER BY side),
  'passedChecks',ARRAY(SELECT kind FROM npay.identity_checks WHERE organization_id=k.organization_id AND case_id=k.id AND passed ORDER BY kind))
 FROM npay.kyc_cases k JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(k.organization_id,k.agent_id)
 JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
 LEFT JOIN npay_private.mobile_registrations m ON m.account_id=d.account_id AND m.case_id=k.id
 WHERE session_user='npay_accounts' AND p.active AND d.account_id=account_ AND k.id=case_
  AND NOT EXISTS(SELECT FROM npay.kyc_documents x WHERE x.organization_id=k.organization_id AND x.case_id=k.id AND x.source='NPAY_MOBILE_FIXTURE')
$$;

CREATE OR REPLACE FUNCTION npay_private.kyc_document_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Historical row is immutable' USING ERRCODE='55000'; END IF;
 IF current_user<>'npay_owner' OR (to_jsonb(NEW)-'quality_pass') IS DISTINCT FROM (to_jsonb(OLD)-'quality_pass') OR
    (OLD.quality_pass AND NOT NEW.quality_pass) THEN RAISE EXCEPTION 'Historical row is immutable' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER immutable ON npay.kyc_documents;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_documents FOR EACH ROW EXECUTE FUNCTION npay_private.kyc_document_guard();

CREATE FUNCTION npay_private.dashboard_mobile_review_evidence(admin_ uuid,proof_ bytea,case_ uuid,
 front_pass_ boolean,back_pass_ boolean,government_ boolean,aml_ boolean,ocr_ boolean,screening_ boolean,reason_ text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases; d npay.kyc_documents; kind_ text; pass_ boolean;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']); PERFORM npay_private.lock_org(org);
 SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=case_ FOR UPDATE;
 IF k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW','CHANGES_REQUIRED') OR nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE check_violation; END IF;
 IF EXISTS(SELECT FROM npay_private.dashboard_events e WHERE e.organization_id=org AND e.actor_id=actor AND e.subject_id=case_ AND e.action='KYC_EVIDENCE_RECORDED' AND e.reason=btrim(reason_)) THEN RETURN; END IF;
 IF EXISTS(SELECT FROM npay.kyc_document_reviews WHERE organization_id=org AND case_id=case_) OR EXISTS(SELECT FROM npay.identity_checks WHERE organization_id=org AND case_id=case_) THEN
   RAISE check_violation USING MESSAGE='Compliance evidence is already recorded for this case';
 END IF;
 IF (SELECT count(DISTINCT d.side) FROM npay.kyc_documents d JOIN npay.access_events a ON a.document_id=d.id
    WHERE d.organization_id=org AND d.case_id=case_ AND a.actor_id=actor AND a.purpose='COMPLIANCE_REVIEW')<>2 OR
    NOT EXISTS(SELECT FROM npay_private.dashboard_events e WHERE e.organization_id=org AND e.actor_id=actor AND e.subject_id=case_ AND e.action='KYC_PROFILE_OPENED')
   THEN RAISE insufficient_privilege USING MESSAGE='Open the customer profile and both ID images before recording review results'; END IF;
 FOR d IN SELECT * FROM npay.kyc_documents WHERE organization_id=org AND case_id=case_ AND source='NPAY_MOBILE_CAPTURE' FOR UPDATE LOOP
   pass_:=CASE d.side WHEN 'front' THEN front_pass_ ELSE back_pass_ END;
   INSERT INTO npay.kyc_document_reviews(organization_id,agent_id,case_id,document_id,actor_id,passed,source,digest)
    VALUES(org,d.agent_id,case_,d.id,actor,pass_,'ADMIN_MANUAL_DOCUMENT_REVIEW',sha256(convert_to(concat_ws('|',d.id,pass_,actor,reason_),'UTF8')))
    ON CONFLICT(case_id,document_id) DO NOTHING;
   UPDATE npay.kyc_documents SET quality_pass=pass_ WHERE id=d.id AND NOT quality_pass;
 END LOOP;
 FOREACH kind_ IN ARRAY ARRAY['GOVERNMENT','AML','OCR_REVIEW'] LOOP
   pass_:=CASE kind_ WHEN 'GOVERNMENT' THEN government_ WHEN 'AML' THEN aml_ ELSE ocr_ END;
   INSERT INTO npay.identity_checks(organization_id,agent_id,case_id,kind,passed,actor_id,source,digest)
    VALUES(org,k.agent_id,case_,kind_,pass_,actor,'ADMIN_MANUAL_KYC_REVIEW',sha256(convert_to(concat_ws('|',case_,kind_,pass_,actor,reason_),'UTF8')))
    ON CONFLICT(case_id,kind) DO NOTHING;
 END LOOP;
 UPDATE npay.kyc_cases SET screening_clear=screening_ WHERE id=case_;
 INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason)
  VALUES(org,admin_,actor,case_,'KYC_EVIDENCE_RECORDED',btrim(reason_));
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION npay_private.dashboard_mobile_document(admin_ uuid,proof_ bytea,case_ uuid,side_ text)
RETURNS TABLE(account_id uuid,request_id uuid,ciphertext bytea,digest bytea) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; doc npay.kyc_documents; reg npay_private.mobile_registrations;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
 SELECT d.* INTO STRICT doc FROM npay.kyc_documents d WHERE d.organization_id=org AND d.case_id=case_ AND d.side=side_ AND d.source='NPAY_MOBILE_CAPTURE';
 SELECT m.* INTO STRICT reg FROM npay_private.mobile_registrations m JOIN npay_private.dashboard_agents a ON a.account_id=m.account_id WHERE m.case_id=case_ AND (a.organization_id,a.agent_id)=(org,doc.agent_id);
 INSERT INTO npay.access_events(organization_id,agent_id,actor_id,source,digest,document_id,purpose,correlation_id)
 VALUES(org,doc.agent_id,actor,'ADMIN_MOBILE_KYC_REVIEW',doc.digest,doc.id,'COMPLIANCE_REVIEW',gen_random_uuid());
 RETURN QUERY SELECT reg.account_id,reg.request_id,doc.ciphertext,doc.digest;
END $$;
CREATE FUNCTION npay_private.dashboard_mobile_profile(admin_ uuid,proof_ bytea,case_ uuid)
RETURNS TABLE(account_id uuid,request_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; reg npay_private.mobile_registrations;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
 SELECT m.* INTO STRICT reg FROM npay_private.mobile_registrations m JOIN npay.kyc_cases k ON k.id=m.case_id
  WHERE m.case_id=case_ AND k.organization_id=org AND EXISTS
   (SELECT FROM npay.kyc_documents d WHERE d.organization_id=org AND d.case_id=case_ AND d.source='NPAY_MOBILE_CAPTURE');
 INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action)
  VALUES(org,admin_,actor,case_,'KYC_PROFILE_OPENED');
 RETURN QUERY SELECT reg.account_id,reg.request_id;
END $$;
CREATE OR REPLACE FUNCTION npay_private.dashboard_mobile_cases(admin_ uuid,ids_ uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT m.case_id FROM npay_private.mobile_registrations m JOIN npay.kyc_cases k ON k.id=m.case_id
 WHERE k.organization_id=npay_private.dashboard_org(admin_) AND m.case_id=ANY(ids_) AND EXISTS
  (SELECT FROM npay.kyc_documents d WHERE d.case_id=m.case_id AND d.source='NPAY_MOBILE_CAPTURE')
$$;
CREATE FUNCTION npay_private.dashboard_fixture_cases(admin_ uuid,ids_ uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT DISTINCT k.id FROM npay.kyc_cases k JOIN npay.kyc_documents d ON (d.organization_id,d.agent_id,d.case_id)=(k.organization_id,k.agent_id,k.id)
 WHERE k.organization_id=npay_private.dashboard_org(admin_) AND k.id=ANY(ids_) AND d.source='NPAY_MOBILE_FIXTURE'
$$;
CREATE FUNCTION npay_private.mobile_fixture_cases(account_ uuid,ids_ uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT DISTINCT k.id FROM npay_private.dashboard_agents a JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(a.organization_id,a.agent_id,a.principal_id)
 JOIN npay.kyc_cases k ON (k.organization_id,k.agent_id)=(a.organization_id,a.agent_id) JOIN npay.kyc_documents d ON (d.organization_id,d.agent_id,d.case_id)=(k.organization_id,k.agent_id,k.id)
 WHERE session_user='npay_accounts' AND a.account_id=account_ AND p.active AND p.role='agent' AND k.id=ANY(ids_) AND d.source='NPAY_MOBILE_FIXTURE'
$$;
REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_document(uuid,bytea,uuid,text),npay_private.dashboard_mobile_profile(uuid,bytea,uuid),npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text),npay_private.dashboard_fixture_cases(uuid,uuid[]),npay_private.mobile_fixture_cases(uuid,uuid[]) FROM PUBLIC;
