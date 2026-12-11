CREATE OR REPLACE FUNCTION npay_private.post_allocation(intent uuid,k text) RETURNS npay.post_result
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay.allocations; actor uuid; r npay.post_result; snap uuid; treasury uuid; wallet uuid;
BEGIN
 SELECT * INTO STRICT a FROM npay.allocations WHERE id=intent;
 actor:=npay_private.authorize(a.organization_id,a.agent_id,ARRAY['maker','checker']); PERFORM npay_private.lock_org(a.organization_id);
 r:=npay_private.replay(a.organization_id,actor,k,'allocation',intent); IF r IS NOT NULL THEN RETURN r; END IF;
 SELECT * INTO STRICT a FROM npay.allocations WHERE id=intent FOR UPDATE;
 IF a.status<>'APPROVED' OR NOT EXISTS(SELECT FROM npay.principals WHERE id=a.maker_id AND role='maker' AND active)
 OR NOT EXISTS(SELECT FROM npay.principals WHERE id=a.checker_id AND role='checker' AND active)
 OR NOT EXISTS(SELECT FROM npay.agents WHERE id=a.agent_id AND status='ACTIVE')
 THEN RAISE check_violation USING MESSAGE='Active agent and independent approval required'; END IF;
 IF a.topup_id IS NOT NULL AND NOT EXISTS(SELECT FROM npay.topup_requests WHERE id=a.topup_id AND amount_minor=a.amount_minor AND status='APPROVED' AND a.kind='ALLOCATE') THEN RAISE check_violation; END IF;
 IF a.kind='ALLOCATE' THEN snap:=npay_private.fresh_snapshot(a.organization_id,a.amount_minor);
 ELSIF a.kind='RECOVER' THEN
   IF EXISTS(SELECT FROM npay.reconciliation_items WHERE organization_id=a.organization_id AND resolved_at IS NULL)
     OR EXISTS(SELECT FROM npay.organizations WHERE id=a.organization_id AND frozen)
   THEN RAISE check_violation USING MESSAGE='Reconciliation freeze'; END IF;
   snap:=NULL;
 ELSE RAISE check_violation; END IF;
 treasury:=npay_private.account(a.organization_id,'TREASURY_AVAILABLE',NULL); wallet:=npay_private.account(a.organization_id,'AGENT_AVAILABLE',a.agent_id);
 r:=npay_private.move(a.organization_id,actor,intent,'allocation/'||intent,
   CASE a.kind WHEN 'ALLOCATE' THEN treasury ELSE wallet END,
   CASE a.kind WHEN 'ALLOCATE' THEN wallet ELSE treasury END,a.amount_minor,snap);
 UPDATE npay.allocations SET status='POSTED',version=version+1 WHERE id=intent;
 UPDATE npay.topup_requests SET status='POSTED',version=version+1 WHERE id=a.topup_id;
 RETURN npay_private.remember(a.organization_id,actor,k,'allocation',intent,r);
END $$;

CREATE OR REPLACE FUNCTION npay_private.recover_allocation(intent uuid,k text) RETURNS npay.post_result
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay.allocations; result npay.post_result;
BEGIN
 SELECT * INTO STRICT a FROM npay.allocations WHERE id=intent;
 IF a.kind<>'RECOVER' OR a.topup_id IS NOT NULL THEN RAISE check_violation; END IF;
 result:=npay_private.post_allocation(intent,k);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION npay_private.dashboard_allocation(admin_ uuid,proof_ bytea,agent_ uuid,id_ uuid,action_ text,minor_ bigint,version_ integer)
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
   IF a.version IS DISTINCT FROM version_ THEN RAISE check_violation; END IF;
   PERFORM npay_private.approve_allocation(id_,version_);
   IF a.kind='RECOVER' THEN
     PERFORM npay_private.recover_allocation(id_,'wallet-recovery/'||id_::text);
   END IF;
  WHEN action_='post' THEN
   IF a.status='POSTED' THEN RETURN a.status; END IF;
   IF a.version IS DISTINCT FROM version_ THEN RAISE check_violation; END IF;
   IF a.kind='RECOVER' THEN
     PERFORM npay_private.recover_allocation(id_,'wallet-recovery/'||id_::text);
   ELSE
     PERFORM npay_private.post_allocation(id_,'web-post/'||id_::text);
   END IF;
  ELSE RAISE invalid_parameter_value;
 END CASE;
 INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action)
 VALUES(org,admin_,actor,id_,action_);
 RETURN (SELECT status FROM npay.allocations WHERE id=id_ AND organization_id=org);
END $$;
REVOKE ALL ON FUNCTION npay_private.post_allocation(uuid,text),
 npay_private.recover_allocation(uuid,text),
 npay_private.dashboard_allocation(uuid,bytea,uuid,uuid,text,bigint,integer) FROM PUBLIC;
