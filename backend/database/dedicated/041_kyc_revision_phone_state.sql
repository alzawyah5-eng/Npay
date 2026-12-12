-- Migration 039 was recorded before its final phone-state return column was
-- added. Forward-replace the exact function signature; keep its scoped account
-- check and encrypted document/profile boundary intact.
DROP FUNCTION npay_private.mobile_case_revision_data(uuid,uuid);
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
REVOKE ALL ON FUNCTION npay_private.mobile_case_revision_data(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.mobile_case_revision_data(uuid,uuid) TO npay_accounts;
