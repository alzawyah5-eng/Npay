-- Return encrypted phone evidence only to the owning agent account and only
-- for its current, approved customer case. The API sends the SMS; plaintext
-- customer data never enters a SQL result or provider log.
CREATE FUNCTION npay_private.mobile_phone_verification_target(account_ uuid,customer_ uuid)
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
   WHERE (c.organization_id,c.agent_id,c.id)=(link.organization_id,link.agent_id,customer_)
     AND c.phone_verified_at IS NULL AND c.consent_at IS NOT NULL
     AND current_case.status='APPROVED' AND current_case.verified_at IS NOT NULL
     AND current_date BETWEEN current_case.issued_on AND current_case.valid_until
     AND EXISTS(SELECT FROM npay.agents a WHERE (a.organization_id,a.id)=(c.organization_id,c.agent_id) AND a.status='ACTIVE')
     AND NOT EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id
       AND (newer.created_at,newer.id)>(current_case.created_at,current_case.id))
     AND NOT EXISTS(SELECT FROM npay.organizations o WHERE o.id=c.organization_id AND o.frozen)
     AND NOT EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=c.organization_id AND h.active
       AND (h.agent_id IS NULL OR h.agent_id=c.agent_id));
END $$;

-- This command consumes only a challenge verified by the authenticated API,
-- records immutable SMS verification evidence, and unlocks transfer eligibility.
CREATE FUNCTION npay_private.mobile_confirm_customer_phone(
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

  SELECT * INTO c FROM npay.customers WHERE (organization_id,agent_id,id)=
    (link.organization_id,link.agent_id,customer_) FOR UPDATE;
  SELECT k.* INTO current_case FROM npay.kyc_cases k WHERE
    (k.organization_id,k.agent_id,k.customer_id)=(link.organization_id,link.agent_id,customer_)
    ORDER BY k.created_at DESC,k.id DESC LIMIT 1;
  IF current_case.id IS NULL OR current_case.status<>'APPROVED' OR current_case.verified_at IS NULL
    OR current_date NOT BETWEEN current_case.issued_on AND current_case.valid_until
    OR c.consent_at IS NULL OR EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id
      AND (newer.created_at,newer.id)>(current_case.created_at,current_case.id))
    OR EXISTS(SELECT FROM npay.organizations o WHERE o.id=c.organization_id AND o.frozen)
    OR EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=c.organization_id AND h.active
      AND (h.agent_id IS NULL OR h.agent_id=c.agent_id)) THEN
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
      (link.organization_id,link.agent_id,customer_,'PHONE',sha256(phone_ciphertext_))) THEN
    RAISE check_violation USING MESSAGE='Phone evidence does not match the registered customer contact.';
  END IF;

  IF c.phone_verified_at IS NULL THEN
    UPDATE npay.customers SET phone_verified_at=clock_timestamp(),version=version+1
      WHERE (organization_id,agent_id,id)=(link.organization_id,link.agent_id,customer_);
  END IF;
  IF NOT EXISTS(SELECT FROM npay.customer_contacts contact WHERE
    (contact.organization_id,contact.agent_id,contact.customer_id,contact.kind,contact.digest,contact.source)=
      (link.organization_id,link.agent_id,customer_,'PHONE',sha256(phone_ciphertext_),'NPAY_MOBILE_SMS_OTP')
      AND contact.verified_at IS NOT NULL) THEN
    INSERT INTO npay.customer_contacts(organization_id,actor_id,agent_id,source,digest,customer_id,kind,ciphertext,key_version,verified_at)
      VALUES(link.organization_id,link.principal_id,link.agent_id,'NPAY_MOBILE_SMS_OTP',sha256(phone_ciphertext_),customer_,'PHONE',phone_ciphertext_,1,clock_timestamp());
  END IF;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION npay_private.mobile_phone_verification_target(uuid,uuid),
  npay_private.mobile_confirm_customer_phone(uuid,uuid,uuid,bytea,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.mobile_phone_verification_target(uuid,uuid),
  npay_private.mobile_confirm_customer_phone(uuid,uuid,uuid,bytea,bytea) TO npay_accounts;
