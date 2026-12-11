CREATE OR REPLACE FUNCTION npay_private.dashboard_recovery_requests(admin_ uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_);
BEGIN
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind','RECOVER','accountId',d.account_id,'amountMinor',r.amount_minor::text,'status',r.status,'version',r.version,'createdAt',r.created_at,'journalId',n.journal_id,'walletAgentId',r.agent_id,'availableActions',CASE WHEN r.status='REQUESTED' THEN jsonb_build_array('approve') ELSE '[]'::jsonb END) ORDER BY r.created_at DESC,r.id DESC)
 FROM npay.recovery_requests r JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(r.organization_id,r.agent_id)
 LEFT JOIN npay.allocation_notifications n ON n.allocation_id=r.id WHERE r.organization_id=org),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_recovery_requests(uuid) FROM PUBLIC;
