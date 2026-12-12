-- Checklist events may only be added to a currently open KYC submission.
-- Corrections are reviewed on the agent's new case, never by reopening history.
CREATE FUNCTION npay_private.guard_kyc_review_event_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,pg_temp
AS $$
DECLARE case_status text;
BEGIN
  SELECT k.status INTO case_status
    FROM npay.kyc_cases k
   WHERE k.organization_id=NEW.organization_id
     AND k.agent_id=NEW.agent_id
     AND k.id=NEW.case_id
   FOR UPDATE;

  IF NOT FOUND OR case_status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW') THEN
    RAISE check_violation USING MESSAGE='KYC checklist changes require a new open submission';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION npay_private.guard_kyc_review_event_status() FROM PUBLIC;
CREATE TRIGGER kyc_review_event_open_case_only
  BEFORE INSERT ON npay.kyc_requirement_review_events
  FOR EACH ROW EXECUTE FUNCTION npay_private.guard_kyc_review_event_status();

