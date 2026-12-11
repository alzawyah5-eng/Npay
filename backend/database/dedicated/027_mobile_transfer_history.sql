CREATE FUNCTION npay_private.mobile_transfer_history(account_ uuid,status_ text,currency_ text,customer_ uuid,since_ timestamptz,before_ timestamptz,id_ uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC),'[]') FROM (
 SELECT t.id,t.created_at AS "createdAt",t.status,q.total_minor::text AS "debitMinor",q.target_currency AS currency,
   q.receive_minor::text AS "receiveMinor",q.fee_minor::text AS "feeMinor",rc.id AS "receiptId",
   rc.amount_minor::text AS "receiptMinor",rc.currency AS "receiptCurrency",rc.journal_id AS "journalId"
 FROM npay.transfers t JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(t.organization_id,t.agent_id)
 JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
 JOIN npay.quotes q ON (q.organization_id,q.agent_id,q.id)=(t.organization_id,t.agent_id,t.quote_id)
 LEFT JOIN npay.receipts rc ON (rc.organization_id,rc.agent_id,rc.transfer_id)=(t.organization_id,t.agent_id,t.id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND p.active AND (status_ IS NULL OR t.status=status_)
 AND (currency_ IS NULL OR q.target_currency=currency_) AND (customer_ IS NULL OR q.customer_id=customer_)
 AND (since_ IS NULL OR t.created_at>=since_) AND (before_ IS NULL OR (t.created_at,t.id)<(before_,id_))
 ORDER BY t.created_at DESC,t.id DESC LIMIT 51) r
$$;
CREATE FUNCTION npay_private.mobile_transfer_timeline(account_ uuid,transfer_ uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('events',ARRAY(SELECT jsonb_build_object('state',e.state,'at',e.created_at,'version',e.transfer_version)
 FROM npay.transfer_events e WHERE (e.organization_id,e.agent_id,e.transfer_id)=(t.organization_id,t.agent_id,t.id) ORDER BY e.transfer_version,e.id))
 FROM npay.transfers t JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(t.organization_id,t.agent_id)
 JOIN npay.principals p ON (p.organization_id,p.agent_id,p.id)=(d.organization_id,d.agent_id,d.principal_id)
 WHERE session_user='npay_accounts' AND d.account_id=account_ AND p.active AND t.id=transfer_
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_transfer_history(uuid,text,text,uuid,timestamptz,timestamptz,uuid),npay_private.mobile_transfer_timeline(uuid,uuid) FROM PUBLIC;
