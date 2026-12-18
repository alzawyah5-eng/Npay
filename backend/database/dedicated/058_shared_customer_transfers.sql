-- Quotes charge the serving agent while the registration and beneficiary remain linked to each other.
ALTER TABLE npay.kyc_cases ADD UNIQUE(organization_id,customer_id,id);
ALTER TABLE npay.beneficiaries ADD UNIQUE(organization_id,customer_id,id);
ALTER TABLE npay.beneficiary_versions ADD UNIQUE(organization_id,beneficiary_id,revision);
ALTER TABLE npay.quotes
 DROP CONSTRAINT quotes_organization_id_agent_id_customer_id_fkey,
 DROP CONSTRAINT quotes_organization_id_agent_id_customer_id_case_id_fkey,
 DROP CONSTRAINT quotes_organization_id_agent_id_customer_id_beneficiary_id_fkey,
 DROP CONSTRAINT quotes_organization_id_agent_id_beneficiary_id_beneficiary_fkey,
 ADD FOREIGN KEY(organization_id,customer_id) REFERENCES npay.customers(organization_id,id) ON DELETE RESTRICT,
 ADD FOREIGN KEY(organization_id,customer_id,case_id) REFERENCES npay.kyc_cases(organization_id,customer_id,id) ON DELETE RESTRICT,
 ADD FOREIGN KEY(organization_id,customer_id,beneficiary_id) REFERENCES npay.beneficiaries(organization_id,customer_id,id) ON DELETE RESTRICT,
 ADD FOREIGN KEY(organization_id,beneficiary_id,beneficiary_version) REFERENCES npay.beneficiary_versions(organization_id,beneficiary_id,revision) ON DELETE RESTRICT;
ALTER TABLE npay_private.sandbox_instructions
 DROP CONSTRAINT sandbox_instructions_organization_id_agent_id_beneficiary__fkey,
 ADD FOREIGN KEY(organization_id,beneficiary_version_id) REFERENCES npay.beneficiary_versions(organization_id,id) ON DELETE RESTRICT;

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
 SELECT FROM npay.agents a JOIN npay.customers c ON c.organization_id=a.organization_id JOIN npay.kyc_cases kc ON kc.customer_id=c.id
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
 OR EXISTS(SELECT FROM npay.holds WHERE organization_id=t.organization_id AND (agent_id IS NULL OR agent_id=t.agent_id OR agent_id=(SELECT agent_id FROM npay.customers WHERE id=q.customer_id)) AND active AND (transfer_id IS NULL OR transfer_id=tid))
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
    JOIN npay.customers c ON c.organization_id=a.organization_id AND c.id=q.customer_id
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
      AND NOT EXISTS(SELECT FROM npay.holds WHERE organization_id=a.organization_id AND (agent_id IS NULL OR agent_id IN (a.id,c.agent_id)) AND active AND transfer_id IS NULL)
      AND NOT EXISTS(SELECT FROM npay.reconciliation_items WHERE organization_id=o.id AND resolved_at IS NULL)
  )
$$;
CREATE FUNCTION npay_private.prepare_sandbox_instruction(
  intent uuid, beneficiary uuid, route_ text, send_ npay.positive_minor, registration_ text, contact_ bigint,
  member_ text, approval_ text, profile_ text, network_ text, funding_ text, maximum_ npay.positive_minor,
  expires_ timestamptz, payment_ text, serving_agent_ uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE b npay.beneficiaries; p npay.policies; q npay.quotes; old_ npay_private.sandbox_instructions;
  revision_ uuid; case_ uuid; actor uuid; input_ bytea; terms_ bytea;
BEGIN
  SELECT * INTO STRICT b FROM npay.beneficiaries WHERE id=beneficiary AND organization_id=nullif(current_setting('npay.organization',true),'')::uuid;
  serving_agent_:=coalesce(serving_agent_,b.agent_id);
  actor:=npay_private.authorize(b.organization_id,serving_agent_,ARRAY['maker']);
  PERFORM npay_private.lock_org(b.organization_id);
  IF payment_ IS NULL OR payment_ !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' OR network_ IS NULL OR length(network_) NOT BETWEEN 1 AND 64 THEN RAISE invalid_parameter_value; END IF;
  input_:=sha256(convert_to(jsonb_build_array(beneficiary,route_,send_,registration_,contact_,member_,approval_,profile_,network_,funding_,maximum_,extract(epoch FROM expires_),payment_)::text,'UTF8'));
  IF serving_agent_<>b.agent_id THEN input_:=sha256(input_||uuid_send(serving_agent_)); END IF;
  SELECT * INTO old_ FROM npay_private.sandbox_instructions WHERE id=intent;
  IF FOUND THEN
    IF old_.maker_id<>actor OR old_.input_digest<>input_ THEN RAISE unique_violation; END IF;
    RETURN intent;
  END IF;
  IF b.route<>route_ OR expires_<=clock_timestamp() OR expires_>clock_timestamp()+interval '24 hours' OR
     NOT EXISTS(SELECT FROM npay_private.sandbox_merchants WHERE organization_id=b.organization_id AND member_id=member_) THEN RAISE check_violation; END IF;
  SELECT * INTO STRICT p FROM npay.policies WHERE organization_id=b.organization_id AND route=b.route AND approved_at<=now() ORDER BY version DESC LIMIT 1;
  SELECT id INTO STRICT revision_ FROM npay.beneficiary_versions WHERE beneficiary_id=b.id AND revision=b.version;
  SELECT id INTO STRICT case_ FROM npay.kyc_cases WHERE customer_id=b.customer_id ORDER BY version DESC,created_at DESC LIMIT 1;
  INSERT INTO npay.quotes(organization_id,agent_id,customer_id,case_id,beneficiary_id,beneficiary_version,policy_id,send_minor,fee_minor,total_minor,receive_minor,target_currency,expires_at)
    VALUES(b.organization_id,serving_agent_,b.customer_id,case_,b.id,b.version,p.id,send_,p.fee_minor,send_+p.fee_minor,round(send_*p.rate),left(b.route,3),expires_) RETURNING * INTO q;
  IF NOT npay_private.sandbox_eligible(q,revision_) THEN RAISE check_violation; END IF;
  terms_:=sha256(input_||uuid_send(q.id)||uuid_send(revision_)||int8send(q.receive_minor)||int8send(q.total_minor));
  INSERT INTO npay_private.sandbox_instructions(id,organization_id,agent_id,member_id,maker_id,quote_id,beneficiary_version_id,route,registration_no,contact_id,approval_ref,profile_digest,network,funding_currency,max_debit_minor,payment_digest,input_digest,terms_digest)
    VALUES(intent,b.organization_id,serving_agent_,member_,actor,q.id,revision_,route_,registration_,contact_,approval_,profile_,network_,funding_,maximum_,sha256(convert_to(payment_,'UTF8')),input_,terms_);
  RETURN intent;
END $$;
REVOKE ALL ON FUNCTION npay_private.prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text,uuid) TO npay_api;
CREATE OR REPLACE FUNCTION npay_private.mobile_phone_verification_target(account_ uuid,customer_ uuid)
RETURNS TABLE(registration_request_id uuid,profile_ciphertext bytea,phone_ciphertext bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE link npay_private.dashboard_agents;
BEGIN
  IF session_user<>'npay_accounts' THEN RAISE insufficient_privilege; END IF;
  SELECT d.* INTO link FROM npay_private.dashboard_agents d
   JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
   WHERE d.account_id=account_ AND p.active AND p.role='agent';
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;

  RETURN QUERY
  SELECT cp.request_id,cp.profile_ciphertext,cc.ciphertext
    FROM npay.customers c
    JOIN LATERAL (SELECT k.* FROM npay.kyc_cases k
      WHERE (k.organization_id,k.agent_id,k.customer_id)=(c.organization_id,c.agent_id,c.id)
      ORDER BY k.created_at DESC,k.id DESC LIMIT 1) current_case ON true
    JOIN npay_private.mobile_registrations mr ON mr.case_id=current_case.id
    JOIN npay_app.mobile_case_profiles cp ON (cp.account_id,cp.request_id,cp.case_id)=(mr.account_id,mr.request_id,mr.case_id)
    JOIN LATERAL (SELECT contact.ciphertext FROM npay.customer_contacts contact
      WHERE (contact.organization_id,contact.agent_id,contact.customer_id,contact.kind)=
            (c.organization_id,c.agent_id,c.id,'PHONE')
      ORDER BY contact.created_at DESC,contact.id DESC LIMIT 1) cc ON true
   WHERE (c.organization_id,c.id)=(link.organization_id,customer_) AND EXISTS(SELECT FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_]))
     AND c.phone_verified_at IS NULL AND c.consent_at IS NOT NULL
     AND current_case.status='APPROVED' AND current_case.verified_at IS NOT NULL
     AND current_date BETWEEN current_case.issued_on AND current_case.valid_until
     AND EXISTS(SELECT FROM npay.agents a WHERE (a.organization_id,a.id)=(c.organization_id,c.agent_id) AND a.status='ACTIVE')
     AND NOT EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id
       AND (newer.created_at,newer.id)>(current_case.created_at,current_case.id))
     AND NOT EXISTS(SELECT FROM npay.organizations o WHERE o.id=c.organization_id AND o.frozen)
     AND NOT EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=c.organization_id AND h.active
       AND (h.agent_id IS NULL OR h.agent_id IN (c.agent_id,link.agent_id)));
END $$;

-- This command consumes only a challenge verified by the authenticated API,
-- records immutable SMS verification evidence, and unlocks transfer eligibility.
CREATE OR REPLACE FUNCTION npay_private.mobile_confirm_customer_phone(
  account_ uuid,customer_ uuid,request_ uuid,phone_digest_ bytea,phone_ciphertext_ bytea
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE link npay_private.dashboard_agents; current_case npay.kyc_cases; c npay.customers;
BEGIN
  IF session_user<>'npay_accounts' OR octet_length(phone_digest_)<>32 OR octet_length(phone_ciphertext_)<29
    THEN RAISE insufficient_privilege; END IF;
  SELECT d.* INTO link FROM npay_private.dashboard_agents d
   JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
   WHERE d.account_id=account_ AND p.active AND p.role='agent';
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  PERFORM npay_private.lock_org(link.organization_id);

  IF NOT EXISTS(SELECT FROM npay_private.directory_codes(account_,'mobile',ARRAY[customer_])) THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT c FROM npay.customers WHERE (organization_id,id)=(link.organization_id,customer_) FOR UPDATE;
  SELECT k.* INTO current_case FROM npay.kyc_cases k WHERE
    (k.organization_id,k.agent_id,k.customer_id)=(link.organization_id,c.agent_id,customer_)
    ORDER BY k.created_at DESC,k.id DESC LIMIT 1;
  IF current_case.id IS NULL OR current_case.status<>'APPROVED' OR current_case.verified_at IS NULL
    OR current_date NOT BETWEEN current_case.issued_on AND current_case.valid_until
    OR c.consent_at IS NULL OR EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id
      AND (newer.created_at,newer.id)>(current_case.created_at,current_case.id))
    OR EXISTS(SELECT FROM npay.organizations o WHERE o.id=c.organization_id AND o.frozen)
    OR EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=c.organization_id AND h.active
      AND (h.agent_id IS NULL OR h.agent_id IN (c.agent_id,link.agent_id))) THEN
    RAISE check_violation USING MESSAGE='Customer is not currently eligible for phone verification.';
  END IF;
  IF NOT EXISTS(SELECT FROM npay_app.customer_phone_challenges challenge
    WHERE (challenge.account_id,challenge.request_id,challenge.customer_id)=
      (account_,request_,customer_) AND challenge.phone_digest=phone_digest_
      AND challenge.verified_at IS NOT NULL AND challenge.verified_at<=challenge.expires_at) THEN
    RAISE check_violation USING MESSAGE='Verified phone challenge is missing or expired.';
  END IF;
  IF NOT EXISTS(SELECT FROM npay.customer_contacts contact WHERE
    (contact.organization_id,contact.agent_id,contact.customer_id,contact.kind,contact.digest)=
      (link.organization_id,c.agent_id,customer_,'PHONE',sha256(phone_ciphertext_))) THEN
    RAISE check_violation USING MESSAGE='Phone evidence does not match the registered customer contact.';
  END IF;

  IF c.phone_verified_at IS NULL THEN
    UPDATE npay.customers SET phone_verified_at=clock_timestamp(),version=version+1
      WHERE (organization_id,agent_id,id)=(link.organization_id,c.agent_id,customer_);
  END IF;
  IF NOT EXISTS(SELECT FROM npay.customer_contacts contact WHERE
    (contact.organization_id,contact.agent_id,contact.customer_id,contact.kind,contact.digest,contact.source)=
      (link.organization_id,c.agent_id,customer_,'PHONE',sha256(phone_ciphertext_),'NPAY_MOBILE_SMS_OTP')
      AND contact.verified_at IS NOT NULL) THEN
    INSERT INTO npay.customer_contacts(organization_id,actor_id,agent_id,source,digest,customer_id,kind,ciphertext,key_version,verified_at)
      VALUES(link.organization_id,link.principal_id,c.agent_id,'NPAY_MOBILE_SMS_OTP',sha256(phone_ciphertext_),customer_,'PHONE',phone_ciphertext_,1,clock_timestamp());
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION npay_private.mobile_phone_verification_target(uuid,uuid),
  npay_private.mobile_confirm_customer_phone(uuid,uuid,uuid,bytea,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.mobile_phone_verification_target(uuid,uuid),
  npay_private.mobile_confirm_customer_phone(uuid,uuid,uuid,bytea,bytea) TO npay_accounts;
