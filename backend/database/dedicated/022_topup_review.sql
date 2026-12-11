-- Dashboard review uses the existing allocation, operator and journal records.
CREATE FUNCTION npay_private.dashboard_topups(admin_ uuid,before_ timestamptz,after_id_ uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); items jsonb;
BEGIN
  SELECT jsonb_agg(to_jsonb(q) ORDER BY q."createdAt" DESC,q.id DESC) INTO items FROM (
    SELECT t.id,a.code AS agent,t.amount_minor::text AS "amountMinor",t.status,t.version,
      to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
      v.id AS "allocationId",v.status AS "allocationStatus",v.version AS "allocationVersion",
      n.journal_id AS "journalId",d.reason,d.created_at AS "rejectedAt"
    FROM npay.topup_requests t JOIN npay.agents a ON (a.organization_id,a.id)=(t.organization_id,t.agent_id)
    LEFT JOIN npay.allocations v ON (v.organization_id,v.topup_id)=(t.organization_id,t.id)
    LEFT JOIN npay.allocation_notifications n ON (n.organization_id,n.allocation_id)=(v.organization_id,v.id)
    LEFT JOIN LATERAL (SELECT e.reason,e.created_at FROM npay_private.dashboard_events e
      WHERE e.organization_id=org AND e.subject_id=t.id AND e.action='reject'
      ORDER BY e.created_at DESC,e.id DESC LIMIT 1) d ON true
    WHERE t.organization_id=org AND (before_ IS NULL OR (t.created_at,t.id)<(before_,after_id_))
    ORDER BY t.created_at DESC,t.id DESC LIMIT 51
  ) q;
  RETURN jsonb_build_object('organization',(SELECT name FROM npay.organizations WHERE id=org),
    'items',coalesce(items,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_topups(uuid,timestamptz,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION npay_private.dashboard_funding(admin_ uuid,proof_ bytea,action_ text,id_ uuid,version_ integer,
  account_ uuid,minor_ bigint,reason_ text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; link npay_private.dashboard_agents;
  r npay.topup_requests; intent npay.allocations;
BEGIN
  IF action_ IS NULL OR action_ NOT IN ('prepare','approve','post','reject') OR version_ IS NULL OR version_<1
    THEN RAISE invalid_parameter_value; END IF;
  IF action_='reject' AND (nullif(btrim(reason_),'') IS NULL OR length(reason_)>240) THEN RAISE invalid_parameter_value; END IF;
  actor:=npay_private.dashboard_actor(org,proof_,CASE action_ WHEN 'prepare' THEN ARRAY['maker']
    WHEN 'approve' THEN ARRAY['checker'] ELSE ARRAY['maker','checker'] END);
  PERFORM npay_private.lock_org(org);
  IF action_='prepare' AND account_ IS NOT NULL THEN
    SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_ AND organization_id=org;
    INSERT INTO npay.topup_requests(id,organization_id,agent_id,amount_minor,actor_id,status)
      VALUES(id_,org,link.agent_id,minor_,link.principal_id,'REQUESTED') ON CONFLICT(id) DO NOTHING;
    IF NOT EXISTS(SELECT FROM npay.topup_requests WHERE id=id_ AND organization_id=org AND agent_id=link.agent_id
      AND actor_id=link.principal_id AND amount_minor=minor_) THEN RAISE unique_violation; END IF;
  END IF;
  SELECT * INTO STRICT r FROM npay.topup_requests WHERE organization_id=org AND id=id_ FOR UPDATE;
  SELECT * INTO intent FROM npay.allocations WHERE organization_id=org AND topup_id=id_ FOR UPDATE;
  IF action_='prepare' AND intent.maker_id=actor THEN RETURN r.status; END IF;
  IF action_='approve' AND intent.checker_id=actor AND r.status IN ('APPROVED','POSTED') THEN RETURN r.status; END IF;
  IF action_='post' AND r.status='POSTED' AND intent.status='POSTED' THEN RETURN r.status; END IF;
  IF action_='reject' AND r.status='REJECTED' AND r.version-1=version_ AND EXISTS(
    SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=id_
      AND admin_id=admin_ AND actor_id=actor AND action='reject' AND reason=reason_) THEN RETURN r.status; END IF;
  IF r.version<>version_ THEN RAISE check_violation USING MESSAGE='Stale request'; END IF;
  CASE action_
    WHEN 'prepare' THEN
      IF r.status<>'REQUESTED' OR intent.id IS NOT NULL THEN RAISE check_violation; END IF;
      PERFORM npay_private.request_allocation(id_,r.agent_id,'ALLOCATE',r.amount_minor,r.id);
    WHEN 'approve' THEN
      IF r.status<>'IN_REVIEW' OR intent.status IS DISTINCT FROM 'REQUESTED' THEN RAISE check_violation; END IF;
      PERFORM npay_private.approve_allocation(intent.id,intent.version);
    WHEN 'post' THEN
      IF r.status NOT IN ('APPROVED','POST_FAILED') OR intent.status IS DISTINCT FROM 'APPROVED'
        OR EXISTS(SELECT FROM npay.allocation_notifications WHERE allocation_id=intent.id)
        THEN RAISE check_violation; END IF;
      -- A retry resumes the same approved intent. Any posting failure rolls back this update.
      IF r.status='POST_FAILED' THEN UPDATE npay.topup_requests SET status='APPROVED' WHERE id=id_; END IF;
      PERFORM npay_private.post_allocation(intent.id,'web-post/'||intent.id);
    WHEN 'reject' THEN
      IF r.status NOT IN ('REQUESTED','IN_REVIEW') OR (intent.id IS NOT NULL AND intent.status<>'REQUESTED')
        THEN RAISE check_violation; END IF;
      UPDATE npay.allocations SET status='REJECTED',version=version+1 WHERE id=intent.id;
      UPDATE npay.topup_requests SET status='REJECTED',version=version+1 WHERE id=id_;
  END CASE;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason)
    VALUES(org,admin_,actor,id_,action_,reason_);
  RETURN (SELECT status FROM npay.topup_requests WHERE id=id_);
END $$;
