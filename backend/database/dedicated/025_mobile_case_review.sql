CREATE FUNCTION npay_private.mobile_case_detail(account_ uuid, case_ uuid) RETURNS jsonb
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
$$;
CREATE FUNCTION npay_private.dashboard_mobile_cases(admin_ uuid, ids_ uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT m.case_id FROM npay_private.mobile_registrations m JOIN npay.kyc_cases k ON k.id=m.case_id
 WHERE k.organization_id=npay_private.dashboard_org(admin_) AND m.case_id=ANY(ids_)
$$;
REVOKE ALL ON FUNCTION npay_private.dashboard_mobile_cases(uuid,uuid[]) FROM PUBLIC;
CREATE FUNCTION npay_private.dashboard_mobile_document(admin_ uuid, proof_ bytea, case_ uuid, side_ text)
RETURNS TABLE (account_id uuid,request_id uuid,ciphertext bytea,digest bytea) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; doc npay.kyc_documents; reg npay_private.mobile_registrations;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
 SELECT d.* INTO STRICT doc FROM npay.kyc_documents d WHERE d.organization_id=org AND d.case_id=case_ AND d.side=side_ AND d.source='NPAY_MOBILE_FIXTURE';
 SELECT m.* INTO STRICT reg FROM npay_private.mobile_registrations m JOIN npay_private.dashboard_agents a ON a.account_id=m.account_id
 WHERE m.case_id=case_ AND (a.organization_id,a.agent_id)=(org,doc.agent_id);
 INSERT INTO npay.access_events(organization_id,agent_id,actor_id,source,digest,document_id,purpose,correlation_id)
 VALUES(org,doc.agent_id,actor,'ADMIN_MOBILE_KYC_REVIEW',doc.digest,doc.id,'COMPLIANCE_REVIEW',gen_random_uuid());
 RETURN QUERY SELECT reg.account_id,reg.request_id,doc.ciphertext,doc.digest;
END $$;
REVOKE ALL ON FUNCTION npay_private.mobile_case_detail(uuid,uuid),npay_private.dashboard_mobile_document(uuid,bytea,uuid,text) FROM PUBLIC;
