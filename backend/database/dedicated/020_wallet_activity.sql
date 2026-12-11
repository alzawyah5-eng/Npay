CREATE FUNCTION npay_private.dashboard_wallet_activity(admin_ uuid,agent_ uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_);
BEGIN
  IF NOT EXISTS(SELECT FROM npay.agents WHERE id=agent_ AND organization_id=org) THEN RAISE no_data_found; END IF;
  RETURN jsonb_build_object('allocations',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) FROM (
    SELECT a.id,a.status,a.kind,a.version,a.created_at AS "createdAt",a.amount_minor::text AS "amountMinor",a.topup_id AS "topupId",n.journal_id AS "journalId"
    FROM npay.allocations a LEFT JOIN npay.allocation_notifications n ON n.allocation_id=a.id
    WHERE a.organization_id=org AND a.agent_id=agent_ ORDER BY a.created_at DESC,a.id DESC LIMIT 50) r),'[]'),
    'reservations',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) FROM (
    SELECT id,transfer_id AS "transferId",amount_minor::text AS "amountMinor",journal_id AS "journalId",final_journal_id AS "finalJournalId",created_at AS "createdAt"
    FROM npay.reservations WHERE organization_id=org AND agent_id=agent_ ORDER BY created_at DESC,id DESC LIMIT 50) r),'[]'));
END $$;

CREATE FUNCTION npay_private.dashboard_allocation(admin_ uuid,proof_ bytea,agent_ uuid,id_ uuid,action_ text,minor_ bigint,version_ integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; a npay.allocations;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,CASE WHEN action_ IN ('ALLOCATE','RECOVER') THEN ARRAY['maker'] WHEN action_='approve' THEN ARRAY['checker'] ELSE ARRAY['maker','checker'] END);
  PERFORM npay_private.lock_org(org);
  IF NOT EXISTS(SELECT FROM npay.agents WHERE id=agent_ AND organization_id=org AND status='ACTIVE') THEN RAISE no_data_found; END IF;
  SELECT * INTO a FROM npay.allocations WHERE id=id_;
  IF FOUND AND (a.organization_id<>org OR a.agent_id<>agent_ OR a.topup_id IS NOT NULL) THEN RAISE insufficient_privilege; END IF;
  CASE
    WHEN action_ IN ('ALLOCATE','RECOVER') THEN
      PERFORM npay_private.request_allocation(id_,agent_,action_,minor_::npay.positive_minor,NULL);
      IF a.id IS NOT NULL THEN RETURN a.status; END IF;
    WHEN action_='approve' THEN
      IF a.checker_id=actor AND a.status IN ('APPROVED','POSTED') THEN RETURN a.status; END IF;
      PERFORM npay_private.approve_allocation(id_,version_);
    WHEN action_='post' THEN
      IF a.status='POSTED' THEN RETURN a.status; END IF;
      IF a.version IS DISTINCT FROM version_ THEN RAISE check_violation; END IF;
      PERFORM npay_private.post_allocation(id_,'web-post/'||id_::text);
    ELSE RAISE invalid_parameter_value;
  END CASE;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action) VALUES(org,admin_,actor,id_,action_);
  RETURN (SELECT status FROM npay.allocations WHERE id=id_ AND organization_id=org);
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_wallet_activity(uuid,uuid),npay_private.dashboard_allocation(uuid,bytea,uuid,uuid,text,bigint,integer) FROM PUBLIC;
