-- The authenticated workspace admin can view names on a customer directory
-- page. The full identity and document commands still require compliance.
CREATE FUNCTION npay_private.dashboard_directory_names(admin_ uuid, customers_ uuid[])
RETURNS TABLE(customer_id uuid, case_id uuid, account_id uuid, request_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_);
BEGIN
  IF customers_ IS NULL OR cardinality(customers_) NOT BETWEEN 1 AND 50 THEN
    RAISE invalid_parameter_value;
  END IF;
  RETURN QUERY
  WITH eligible AS (
    SELECT c.id AS cid,k.id AS kid,m.account_id AS aid,m.request_id AS rid
    FROM npay.customers c
    JOIN npay_private.dashboard_agents a
      ON (a.organization_id,a.agent_id)=(c.organization_id,c.agent_id)
    JOIN LATERAL (
      SELECT kc.id FROM npay.kyc_cases kc
      WHERE (kc.organization_id,kc.agent_id,kc.customer_id)=(c.organization_id,c.agent_id,c.id)
      ORDER BY kc.created_at DESC,kc.id DESC LIMIT 1
    ) k ON true
    JOIN npay_private.mobile_registrations m ON (m.case_id,m.account_id)=(k.id,a.account_id)
    WHERE c.organization_id=org AND NOT c.is_fixture AND c.id=ANY(customers_)
      AND EXISTS (SELECT FROM npay.kyc_documents d
                  WHERE (d.organization_id,d.agent_id,d.case_id)=(org,c.agent_id,k.id)
                    AND d.source='NPAY_MOBILE_CAPTURE')
  ), logged AS (
    INSERT INTO npay_private.dashboard_events(organization_id,admin_id,subject_id,action)
    SELECT org,admin_,e.kid,'CUSTOMER_DIRECTORY_NAME_READ' FROM eligible e
    RETURNING subject_id
  )
  SELECT e.cid,e.kid,e.aid,e.rid FROM eligible e JOIN logged l ON l.subject_id=e.kid;
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_directory_names(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_directory_names(uuid,uuid[]) TO npay_accounts;
