-- Avoid collision between the PL/pgSQL record variable and the document table
-- alias used while validating that compliance opened both ID sides.
CREATE OR REPLACE FUNCTION npay_private.dashboard_mobile_review_evidence(
 admin_ uuid,proof_ bytea,case_ uuid,
 front_pass_ boolean,back_pass_ boolean,government_ boolean,aml_ boolean,ocr_ boolean,screening_ boolean,reason_ text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases; doc_row npay.kyc_documents; kind_ text; pass_ boolean;
BEGIN
 actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']); PERFORM npay_private.lock_org(org);
 SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=case_ FOR UPDATE;
 IF k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW','CHANGES_REQUIRED') OR nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE check_violation; END IF;
 IF EXISTS(SELECT FROM npay_private.dashboard_events e WHERE e.organization_id=org AND e.actor_id=actor AND e.subject_id=case_ AND e.action='KYC_EVIDENCE_RECORDED' AND e.reason=btrim(reason_)) THEN RETURN; END IF;
 IF EXISTS(SELECT FROM npay.kyc_document_reviews WHERE organization_id=org AND case_id=case_) OR EXISTS(SELECT FROM npay.identity_checks WHERE organization_id=org AND case_id=case_) THEN
   RAISE check_violation USING MESSAGE='Compliance evidence is already recorded for this case';
 END IF;
 IF (SELECT count(DISTINCT evidence_doc.side)
       FROM npay.kyc_documents evidence_doc
       JOIN npay.access_events access_event ON access_event.document_id=evidence_doc.id
      WHERE evidence_doc.organization_id=org AND evidence_doc.case_id=case_
        AND access_event.actor_id=actor AND access_event.purpose='COMPLIANCE_REVIEW')<>2 OR
    NOT EXISTS(SELECT FROM npay_private.dashboard_events e WHERE e.organization_id=org AND e.actor_id=actor AND e.subject_id=case_ AND e.action='KYC_PROFILE_OPENED')
   THEN RAISE insufficient_privilege USING MESSAGE='Open the customer profile and both ID images before recording review results'; END IF;
 FOR doc_row IN SELECT * FROM npay.kyc_documents WHERE organization_id=org AND case_id=case_ AND source='NPAY_MOBILE_CAPTURE' FOR UPDATE LOOP
   pass_:=CASE doc_row.side WHEN 'front' THEN front_pass_ ELSE back_pass_ END;
   INSERT INTO npay.kyc_document_reviews(organization_id,agent_id,case_id,document_id,actor_id,passed,source,digest)
    VALUES(org,doc_row.agent_id,case_,doc_row.id,actor,pass_,'ADMIN_MANUAL_DOCUMENT_REVIEW',sha256(convert_to(concat_ws('|',doc_row.id,pass_,actor,reason_),'UTF8')))
    ON CONFLICT(case_id,document_id) DO NOTHING;
   UPDATE npay.kyc_documents SET quality_pass=pass_ WHERE id=doc_row.id AND NOT quality_pass;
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
