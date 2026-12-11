-- Mobile account sessions may inspect only quotes for their own enrolled agent.
CREATE FUNCTION npay_private.mobile_wallet_quote(account_ uuid,customer_ uuid,beneficiary_ uuid,amount_ bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('route',b.route,'revision',b.version,'customerEligible',
   coalesce(k.status='APPROVED' AND current_date BETWEEN k.issued_on AND k.valid_until
     AND k.screening_clear AND k.verified_at IS NOT NULL AND c.consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL,false),
   'restricted',a.status<>'ACTIVE' OR o.frozen OR EXISTS(SELECT FROM npay.holds h WHERE h.organization_id=d.organization_id
     AND (h.agent_id IS NULL OR h.agent_id=a.id) AND h.active AND h.transfer_id IS NULL),
   'quote',CASE WHEN q.id IS NULL THEN NULL ELSE jsonb_build_object('reference',q.id,'sendMinor',q.send_minor::text,'feeMinor',q.fee_minor::text,
     'totalMinor',q.total_minor::text,'receiveMinor',q.receive_minor::text,'currency',q.target_currency,'expiresAt',q.expires_at,
     'expired',q.expires_at<=now(),'rate',p.rate::text,'hasConsent',cn.id IS NOT NULL,
     'paymentVerified',coalesce(pe.verified AND pe.amount_minor=q.total_minor,false),'transferId',t.id,'transferStatus',t.status) END)
 FROM npay_private.dashboard_agents d JOIN npay.principals principal ON (principal.organization_id,principal.agent_id,principal.id)=(d.organization_id,d.agent_id,d.principal_id)
 JOIN npay.agents a ON (a.organization_id,a.id)=(d.organization_id,d.agent_id) JOIN npay.organizations o ON o.id=a.organization_id
 JOIN npay.customers c ON (c.organization_id,c.agent_id,c.id)=(d.organization_id,d.agent_id,customer_)
 JOIN npay.beneficiaries b ON (b.organization_id,b.agent_id,b.customer_id,b.id)=(d.organization_id,d.agent_id,c.id,beneficiary_)
 LEFT JOIN LATERAL (SELECT x.* FROM npay.kyc_cases x WHERE (x.organization_id,x.agent_id,x.customer_id)=(d.organization_id,d.agent_id,c.id) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) k ON true
 LEFT JOIN LATERAL (SELECT x.* FROM npay.quotes x WHERE (x.organization_id,x.agent_id,x.customer_id,x.case_id,x.beneficiary_id,x.beneficiary_version,x.send_minor)=(d.organization_id,d.agent_id,c.id,k.id,b.id,b.version,amount_) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) q ON true
 LEFT JOIN npay.policies p ON (p.organization_id,p.id)=(q.organization_id,q.policy_id)
 LEFT JOIN npay.consents cn ON (cn.organization_id,cn.agent_id,cn.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.payment_evidence pe ON (pe.organization_id,pe.agent_id,pe.quote_id)=(q.organization_id,q.agent_id,q.id)
 LEFT JOIN npay.transfers t ON (t.organization_id,t.agent_id,t.quote_id)=(q.organization_id,q.agent_id,q.id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND principal.active AND principal.role='agent' AND amount_ BETWEEN 1 AND 999999999999
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_wallet_quote(uuid,uuid,uuid,bigint) FROM PUBLIC;

