CREATE TABLE npay_private.sandbox_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL, actor_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('CANCEL','RECHECK')),
  request_key text NOT NULL CHECK(request_key ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(organization_id,actor_id,action,request_key),
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay_private.sandbox_transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE INDEX sandbox_actions_by_transfer ON npay_private.sandbox_actions(transfer_id,created_at,id);
ALTER TABLE npay_private.sandbox_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.sandbox_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.sandbox_actions TO npay_owner USING (true) WITH CHECK (true);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay_private.sandbox_actions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE FUNCTION npay_private.manage_sandbox_transfer(iid uuid, action_ text, key_ text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=nullif(current_setting('npay.organization',true),'')::uuid; actor uuid; t npay_private.sandbox_transfers; prior uuid; armed boolean;
BEGIN
  IF action_ IS NULL OR action_ NOT IN ('CANCEL','RECHECK') THEN RAISE invalid_parameter_value; END IF;
  PERFORM npay_private.lock_org(org);
  SELECT * INTO STRICT t FROM npay_private.sandbox_transfers WHERE id=iid AND npay_private.visible(organization_id,agent_id) FOR UPDATE;
  actor:=npay_private.authorize(org,t.agent_id,CASE action_ WHEN 'CANCEL' THEN ARRAY['agent'] ELSE ARRAY['checker'] END);
  SELECT transfer_id INTO prior FROM npay_private.sandbox_actions WHERE organization_id=org AND actor_id=actor AND action=action_ AND request_key=key_;
  IF FOUND THEN IF prior<>iid THEN RAISE unique_violation; END IF; RETURN prior; END IF;
  SELECT EXISTS(SELECT FROM npay_private.sandbox_backing_checks WHERE transfer_id=iid) INTO armed;
  IF action_='CANCEL' THEN
    IF armed OR t.state NOT IN ('RESERVED','SUBMITTING') THEN RAISE check_violation; END IF;
    UPDATE npay_private.sandbox_transfers SET state='CANCELLED',lease_id=NULL,version=version+1 WHERE id=iid;
  ELSE
    IF NOT armed OR t.state<>'REVIEW' THEN RAISE check_violation; END IF;
    UPDATE npay_private.sandbox_transfers SET state='OUTCOME_UNKNOWN',lease_id=NULL,next_at=clock_timestamp(),version=version+1 WHERE id=iid;
  END IF;
  INSERT INTO npay_private.sandbox_actions(organization_id,agent_id,transfer_id,actor_id,action,request_key) VALUES(org,t.agent_id,iid,actor,action_,key_);
  RETURN iid;
END $$;

-- Sweep unarmed orders even after the relevant profile was withdrawn. Arming and cancellation take the same lock.
CREATE FUNCTION npay_private.expire_sandbox_reservations(member_ text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=nullif(current_setting('npay.organization',true),'')::uuid; changed integer;
BEGIN
  PERFORM npay_private.authorize(org,NULL,ARRAY['worker']);
  IF NOT EXISTS(SELECT FROM npay_private.sandbox_merchants WHERE organization_id=org AND member_id=member_) THEN RETURN 0; END IF;
  PERFORM npay_private.lock_org(org);
  WITH due AS (
    SELECT t.id FROM npay_private.sandbox_transfers t JOIN npay_private.sandbox_instructions i ON i.id=t.id
    JOIN npay.quotes q ON q.id=i.quote_id WHERE t.organization_id=org AND i.member_id=member_ AND t.state IN ('RESERVED','SUBMITTING')
      AND q.expires_at<=clock_timestamp() AND NOT EXISTS(SELECT FROM npay_private.sandbox_backing_checks b WHERE b.transfer_id=t.id)
    ORDER BY q.expires_at,t.id LIMIT 32
  ) UPDATE npay_private.sandbox_transfers t SET state='CANCELLED',lease_id=NULL,version=t.version+1 FROM due WHERE t.id=due.id;
  GET DIAGNOSTICS changed=ROW_COUNT; RETURN changed;
END $$;
REVOKE ALL ON FUNCTION npay_private.manage_sandbox_transfer(uuid,text,text),npay_private.expire_sandbox_reservations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.manage_sandbox_transfer(uuid,text,text) TO npay_api;
GRANT EXECUTE ON FUNCTION npay_private.expire_sandbox_reservations(text) TO npay_worker;
