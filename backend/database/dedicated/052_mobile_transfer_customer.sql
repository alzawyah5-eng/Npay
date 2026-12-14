CREATE FUNCTION npay_private.mobile_transfer_customer_ready(account_ uuid, customer_ uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT session_user='npay_accounts' AND EXISTS (
    SELECT FROM npay_private.dashboard_agents link
    JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(link.organization_id,link.agent_id,link.principal_id)
    JOIN npay.agents a ON (a.organization_id,a.id)=(link.organization_id,link.agent_id)
    JOIN npay.organizations o ON o.id=a.organization_id
    JOIN npay.customers c ON (c.organization_id,c.agent_id)=(a.organization_id,a.id)
    JOIN LATERAL (SELECT k.* FROM npay.kyc_cases k WHERE (k.organization_id,k.agent_id,k.customer_id)=(c.organization_id,c.agent_id,c.id)
      ORDER BY k.created_at DESC,k.id DESC LIMIT 1) k ON true
    WHERE link.account_id=account_ AND c.id=customer_ AND p.active AND p.role='agent'
      AND a.status='ACTIVE' AND NOT o.frozen AND c.consent_at IS NOT NULL
      AND k.status='APPROVED' AND k.verified_at IS NOT NULL AND k.screening_clear
      AND current_date BETWEEN k.issued_on AND k.valid_until
      AND npay_private.transfer_phone_requirement_met(c.phone_verified_at IS NOT NULL)
      AND NOT EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=o.id AND h.active
        AND (h.agent_id IS NULL OR h.agent_id=a.id) AND h.transfer_id IS NULL)
  )
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_transfer_customer_ready(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.mobile_transfer_customer_ready(uuid,uuid) TO npay_accounts;
