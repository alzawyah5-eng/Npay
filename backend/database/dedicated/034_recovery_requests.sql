CREATE TABLE npay.recovery_requests (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 agent_id uuid NOT NULL,
 amount_minor npay.positive_minor NOT NULL,
 status text NOT NULL CHECK(status IN ('REQUESTED','APPROVED','POSTED','REJECTED')),
 version integer NOT NULL CHECK(version>0),
 requested_by uuid NOT NULL,
 reviewed_by uuid,
 created_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 posted_journal_id uuid,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,agent_id,id) REFERENCES npay.allocations(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,requested_by) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,reviewed_by) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.recovery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.recovery_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_scope ON npay.recovery_requests TO npay_owner USING(true) WITH CHECK(true);
CREATE INDEX recovery_requests_queue_idx ON npay.recovery_requests(organization_id,created_at DESC,id DESC) WHERE status IN ('REQUESTED','APPROVED');
CREATE FUNCTION npay_private.sync_recovery_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.kind='RECOVER' THEN
  INSERT INTO npay.recovery_requests(id,organization_id,agent_id,amount_minor,status,version,requested_by,created_at)
  VALUES(NEW.id,NEW.organization_id,NEW.agent_id,NEW.amount_minor,NEW.status,NEW.version,NEW.maker_id,NEW.created_at);
 ELSIF TG_OP='UPDATE' AND NEW.kind='RECOVER' THEN
  UPDATE npay.recovery_requests SET status=NEW.status,version=NEW.version,reviewed_by=NEW.checker_id,updated_at=clock_timestamp(),
   posted_journal_id=coalesce((SELECT journal_id FROM npay.allocation_notifications WHERE allocation_id=NEW.id),posted_journal_id)
   WHERE id=NEW.id AND organization_id=NEW.organization_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER recovery_requests_sync AFTER INSERT OR UPDATE ON npay.allocations FOR EACH ROW EXECUTE FUNCTION npay_private.sync_recovery_request();
INSERT INTO npay.recovery_requests(id,organization_id,agent_id,amount_minor,status,version,requested_by,reviewed_by,created_at,updated_at,posted_journal_id)
SELECT a.id,a.organization_id,a.agent_id,a.amount_minor,a.status,a.version,a.maker_id,a.checker_id,a.created_at,a.created_at,n.journal_id
FROM npay.allocations a LEFT JOIN npay.allocation_notifications n ON n.allocation_id=a.id
WHERE a.kind='RECOVER';
CREATE FUNCTION npay_private.dashboard_recovery_requests(admin_ uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_);
BEGIN
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'kind','RECOVER','agent',a.name,'amountMinor',r.amount_minor::text,'status',r.status,'version',r.version,'createdAt',r.created_at,'journalId',n.journal_id,'walletAgentId',r.agent_id,'availableActions',CASE WHEN r.status='REQUESTED' THEN jsonb_build_array('approve') ELSE '[]'::jsonb END) ORDER BY r.created_at DESC,r.id DESC)
 FROM npay.recovery_requests r JOIN npay_private.dashboard_agents d ON (d.organization_id,d.agent_id)=(r.organization_id,r.agent_id) JOIN npay_app.accounts a ON a.id=d.account_id LEFT JOIN npay.allocation_notifications n ON n.allocation_id=r.id WHERE r.organization_id=org),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION npay_private.sync_recovery_request(),npay_private.dashboard_recovery_requests(uuid) FROM PUBLIC;
