-- The accounts API supplies registered agent account IDs within its read transaction.
-- Ledger-only agents remain available to historical reporting and reconciliation.
CREATE FUNCTION npay_private.dashboard_agent_wallets(
  admin_ uuid, account_ids_ uuid[], before_ timestamptz, after_id_ uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  org uuid := npay_private.dashboard_org(admin_);
  wallets jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(w) ORDER BY w."createdAt" DESC, w.id DESC)
    INTO wallets FROM (
      SELECT a.id, m.account_id AS "accountId", a.code, a.status, a.limit_minor::text AS "limitMinor",
             to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
             available.balance_minor::text AS "availableMinor", reserved.balance_minor::text AS "reservedMinor"
      FROM npay_private.dashboard_agents m
      JOIN npay.agents a ON (a.organization_id,a.id)=(m.organization_id,m.agent_id)
      LEFT JOIN npay.ledger_accounts available ON available.organization_id=org AND available.agent_id=a.id
        AND available.book='CAPACITY' AND available.currency='AED' AND available.code='AGENT_AVAILABLE'
      LEFT JOIN npay.ledger_accounts reserved ON reserved.organization_id=org AND reserved.agent_id=a.id
        AND reserved.book='CAPACITY' AND reserved.currency='AED' AND reserved.code='AGENT_RESERVED'
      WHERE m.organization_id=org AND m.account_id=ANY(account_ids_)
        AND (before_ IS NULL OR (a.created_at,a.id)<(before_,after_id_))
      ORDER BY a.created_at DESC, a.id DESC LIMIT 51
    ) w;
  RETURN jsonb_build_object(
    'organization',(SELECT name FROM npay.organizations WHERE id=org),
    'items',coalesce(wallets,'[]'::jsonb),
    'treasuryMinor',(SELECT balance_minor::text FROM npay.ledger_accounts WHERE organization_id=org
      AND book='CAPACITY' AND currency='AED' AND code='TREASURY_AVAILABLE'),
    'branches',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]'::jsonb)
      FROM npay.branches WHERE organization_id=org)
  );
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_agent_wallets(uuid,uuid[],timestamptz,uuid) FROM PUBLIC;
