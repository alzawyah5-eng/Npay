-- Keep the versioned transition result separately from later transfer states.
CREATE TABLE npay.transition_results (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,agent_id uuid NOT NULL,
 transfer_id uuid NOT NULL,evidence_id uuid NOT NULL UNIQUE,actor_id uuid NOT NULL,
 expected_version integer NOT NULL CHECK(expected_version>0),result_state text NOT NULL,result_version integer NOT NULL CHECK(result_version>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(organization_id,agent_id,transfer_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.transition_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.transition_results FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.transition_results TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.transition_results TO npay_worker,npay_reconciler USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.transition_results FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE INDEX transition_result_evidence ON npay.transition_results(organization_id,agent_id,transfer_id,evidence_id);
CREATE INDEX transition_result_actor ON npay.transition_results(organization_id,actor_id);

ALTER FUNCTION npay_private.transition_transfer(uuid,integer,uuid) RENAME TO apply_transition;
REVOKE ALL ON FUNCTION npay_private.apply_transition(uuid,integer,uuid) FROM npay_worker,npay_reconciler,PUBLIC;
CREATE FUNCTION npay_private.transition_transfer(tid uuid,expected_version integer,eid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; prior npay.transition_results; actor uuid; outcome text;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['worker','reconciler']);
 PERFORM npay_private.lock_org(t.organization_id);
 SELECT * INTO prior FROM npay.transition_results WHERE evidence_id=eid;
 IF FOUND THEN
   IF prior.transfer_id<>tid THEN RAISE unique_violation;END IF;
   RETURN prior.result_state;
 END IF;
 outcome:=npay_private.apply_transition(tid,expected_version,eid);
 INSERT INTO npay.transition_results(organization_id,agent_id,transfer_id,evidence_id,actor_id,expected_version,result_state,result_version)
 SELECT organization_id,agent_id,id,eid,actor,expected_version,outcome,version FROM npay.transfers WHERE id=tid;
 RETURN outcome;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.transition_transfer(uuid,integer,uuid) TO npay_worker,npay_reconciler;

CREATE FUNCTION npay_private.protect_allocation_terms() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF (NEW.organization_id,NEW.agent_id,NEW.amount_minor,NEW.kind,NEW.maker_id,NEW.topup_id) IS DISTINCT FROM
    (OLD.organization_id,OLD.agent_id,OLD.amount_minor,OLD.kind,OLD.maker_id,OLD.topup_id) OR
    (OLD.status IN ('APPROVED','POSTED') AND NEW.checker_id IS DISTINCT FROM OLD.checker_id)
 THEN RAISE object_not_in_prerequisite_state USING MESSAGE='Request a new allocation intent to change approved terms';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_terms BEFORE UPDATE ON npay.allocations FOR EACH ROW EXECUTE FUNCTION npay_private.protect_allocation_terms();
