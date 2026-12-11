-- Correct the mobile KYC document access audit insert. access_events is
-- intentionally agent-agnostic; the protected document already carries the
-- organization, agent and case relationships.
CREATE OR REPLACE FUNCTION npay_private.dashboard_mobile_document(admin_ uuid,proof_ bytea,case_ uuid,side_ text)
RETURNS TABLE(account_id uuid,request_id uuid,ciphertext bytea,digest bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 org uuid:=npay_private.dashboard_org(admin_);
 actor uuid;
 doc npay.kyc_documents;
 reg npay_private.mobile_registrations;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
 SELECT d.* INTO STRICT doc
   FROM npay.kyc_documents d
  WHERE d.organization_id=org AND d.case_id=case_ AND d.side=side_
    AND d.source='NPAY_MOBILE_CAPTURE';
 SELECT m.* INTO STRICT reg
   FROM npay_private.mobile_registrations m
   JOIN npay_private.dashboard_agents a ON a.account_id=m.account_id
  WHERE m.case_id=case_ AND (a.organization_id,a.agent_id)=(org,doc.agent_id);
 INSERT INTO npay.access_events(organization_id,actor_id,source,digest,document_id,purpose,correlation_id)
 VALUES(org,actor,'ADMIN_MOBILE_KYC_REVIEW',doc.digest,doc.id,'COMPLIANCE_REVIEW',gen_random_uuid());
 RETURN QUERY SELECT reg.account_id,reg.request_id,doc.ciphertext,doc.digest;
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_document(uuid,bytea,uuid,text) FROM PUBLIC;
