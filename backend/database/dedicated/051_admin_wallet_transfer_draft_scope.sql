-- Resolve agent account IDs from the authenticated administrator's ledger scope.
CREATE FUNCTION npay_private.dashboard_wallet_draft_agents(admin_ uuid)
RETURNS TABLE(account_id uuid, agent_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT link.account_id, agent.code::text
  FROM npay_private.dashboard_agents AS link
  JOIN npay.agents AS agent ON (agent.organization_id, agent.id)=(link.organization_id, link.agent_id)
  WHERE link.organization_id=npay_private.dashboard_org(admin_)
$$;
REVOKE ALL ON FUNCTION npay_private.dashboard_wallet_draft_agents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_wallet_draft_agents(uuid) TO npay_accounts;
