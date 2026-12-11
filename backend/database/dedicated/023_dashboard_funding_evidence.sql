-- A top-up draws from pooled treasury capacity. Only its posting journal identifies
-- the balance snapshot used for that allocation; treasury credits are organization evidence.
CREATE FUNCTION npay_private.dashboard_topup_evidence(admin_ uuid, request_ uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  org uuid := npay_private.dashboard_org(admin_);
  req npay.topup_requests; snap npay.balance_snapshots;
  posting uuid; recorded_snapshot uuid; treasury bigint;
  backing text; failure text; funds jsonb;
BEGIN
  SELECT * INTO STRICT req FROM npay.topup_requests WHERE organization_id=org AND id=request_;
  SELECT balance_minor INTO treasury FROM npay.ledger_accounts WHERE organization_id=org
    AND book='CAPACITY' AND code='TREASURY_AVAILABLE' AND currency='AED' AND agent_id IS NULL;
  SELECT j.id,j.backing_snapshot_id INTO posting,recorded_snapshot
    FROM npay.allocations a JOIN npay.allocation_notifications n ON (n.organization_id,n.allocation_id)=(org,a.id)
    JOIN npay.journals j ON (j.organization_id,j.id)=(org,n.journal_id)
    WHERE a.organization_id=org AND a.topup_id=req.id;
  IF req.status='POSTED' THEN
    SELECT * INTO snap FROM npay.balance_snapshots WHERE organization_id=org AND id=recorded_snapshot;
    backing:=CASE WHEN snap.id IS NULL THEN 'MISSING' ELSE 'USED_AT_POSTING' END;
  ELSE
    BEGIN
      -- Use the posting ledger's actual freshness, holds, watermark and outstanding balance checks.
      recorded_snapshot:=npay_private.fresh_snapshot(org);
      SELECT * INTO STRICT snap FROM npay.balance_snapshots WHERE organization_id=org AND id=recorded_snapshot;
      backing:='CURRENT';
    EXCEPTION WHEN no_data_found OR check_violation THEN
      GET STACKED DIAGNOSTICS failure = MESSAGE_TEXT;
      SELECT * INTO snap FROM npay.balance_snapshots WHERE organization_id=org
        ORDER BY as_of DESC,created_at DESC,id DESC LIMIT 1;
      backing:=CASE WHEN failure='Reconciliation freeze' THEN 'HOLD'
        WHEN snap.id IS NULL THEN 'MISSING'
        WHEN snap.as_of < clock_timestamp()-interval '5 minutes' THEN 'STALE'
        WHEN snap.as_of > clock_timestamp() THEN 'FUTURE'
        ELSE 'UNRECONCILED' END;
    END;
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f."verifiedAt" DESC,f.id DESC),'[]') INTO funds FROM (
    SELECT e.id,e.verified_at AS "verifiedAt",e.amount_minor::text AS "amountMinor",
      CASE WHEN e.source IN ('MOCK_LOCAL','ROLLBACK_FIXTURE','BANK_STATEMENT','PROVIDER_STATEMENT','RECONCILED_OPENING')
        THEN e.source ELSE 'RECORDED' END AS source,
      encode(e.digest,'hex') AS "sha256",j.id AS "issuanceJournalId"
    FROM npay.funding_evidence e LEFT JOIN npay.journals j ON j.organization_id=org
      AND j.subject_id=e.id AND j.event_ref='issue/'||e.id AND j.book='CAPACITY'
    WHERE e.organization_id=org ORDER BY e.verified_at DESC,e.id DESC LIMIT 5
  ) f;
  RETURN jsonb_build_object('requestId',req.id,'version',req.version,'currency','AED','treasuryMinor',treasury::text,
    'shortfallMinor',CASE WHEN treasury IS NOT NULL THEN greatest(0,req.amount_minor-treasury)::text END,
    'journalId',posting,'backingStatus',backing,'recentFunding',funds,
    'snapshot',CASE WHEN snap.id IS NOT NULL THEN jsonb_build_object('id',snap.id,'asOf',snap.as_of,
      'expiresAt',snap.as_of+interval '5 minutes','availableMinor',snap.available_minor::text,
      'source',CASE WHEN snap.source IN ('MOCK_LOCAL','ROLLBACK_FIXTURE','PROVIDER_API','PROVIDER_STATEMENT')
        THEN snap.source ELSE 'RECORDED' END,'sha256',encode(snap.digest,'hex')) END);
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_topup_evidence(uuid,uuid) FROM PUBLIC;
