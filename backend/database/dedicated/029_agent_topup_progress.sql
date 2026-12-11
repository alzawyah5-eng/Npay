-- The agent reads the same ledger request status used by the admin reviewer.
CREATE FUNCTION npay_private.mobile_topup_status(account_ uuid, request_ uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT t.status::text
  FROM npay_private.dashboard_agents d
  JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
  JOIN npay.topup_requests t ON (t.organization_id,t.agent_id,t.id)=(d.organization_id,d.agent_id,request_)
  WHERE session_user='npay_accounts' AND d.account_id=account_ AND p.active AND p.role='agent'
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_topup_status(uuid,uuid) FROM PUBLIC;
