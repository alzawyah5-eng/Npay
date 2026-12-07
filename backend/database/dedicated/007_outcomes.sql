CREATE FUNCTION npay_private.claim_work() RETURNS TABLE(transfer_id uuid,provider_ref uuid,operation text) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o uuid:=nullif(current_setting('npay.organization',true),'')::uuid; job npay.outbox; ref uuid; backing uuid;
BEGIN
 PERFORM npay_private.authorize(o,NULL,ARRAY['worker']);PERFORM npay_private.lock_org(o);
 SELECT * INTO job FROM npay.outbox w WHERE w.organization_id=o AND w.state<>'DONE' AND w.due_at<=clock_timestamp()
 AND (w.lease_until IS NULL OR w.lease_until<=clock_timestamp())
 AND (w.state='QUERY' OR (EXISTS(SELECT FROM npay.agents WHERE id=w.agent_id AND status='ACTIVE') AND NOT EXISTS(SELECT FROM npay.holds WHERE agent_id=w.agent_id AND active AND (holds.transfer_id IS NULL OR holds.transfer_id=w.transfer_id))))
 ORDER BY w.due_at,w.id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN;END IF;
 IF job.state='SUBMIT' THEN backing:=npay_private.fresh_snapshot(o); END IF;
 UPDATE npay.outbox SET state='QUERY',lease_until=clock_timestamp()+interval '30 seconds',attempts=attempts+1 WHERE id=job.id;
 INSERT INTO npay.provider_attempts(organization_id,agent_id,actor_id,source,digest,transfer_id,attempt,operation,snapshot_id)
 VALUES(o,job.agent_id,npay_private.principal_id(),'OUTBOX',sha256(uuid_send(job.transfer_id)||int4send(job.attempts+1)),job.transfer_id,job.attempts+1,job.state,backing);
 UPDATE npay.transfers t SET status=CASE WHEN job.state='SUBMIT' THEN 'SUBMITTING' ELSE t.status END,version=version+1 WHERE t.id=job.transfer_id RETURNING t.provider_ref INTO ref;
 RETURN QUERY SELECT job.transfer_id,ref,job.state;
END $$;
CREATE FUNCTION npay_private.finalize(tid uuid,eid uuid,outcome_ text) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; e npay.provider_evidence; res npay.reservations; actor uuid; target uuid; r npay.post_result;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['worker','reconciler']);PERFORM npay_private.lock_org(t.organization_id);
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid FOR UPDATE;
 SELECT * INTO STRICT e FROM npay.provider_evidence WHERE id=eid AND transfer_id=tid AND verified AND outcome=outcome_ AND currency='AED';
 SELECT * INTO STRICT res FROM npay.reservations WHERE transfer_id=tid FOR UPDATE;
 IF (outcome_='PAID' AND NOT EXISTS(SELECT FROM npay.settlement_mappings m JOIN npay.principals maker ON maker.id=m.actor_id AND maker.active AND maker.role='maker' JOIN npay.principals checker ON checker.id=m.checker_id AND checker.active AND checker.role='checker' WHERE m.quote_id=t.quote_id AND m.provider_id=e.provider_id AND m.currency=e.currency AND m.expected_debit_minor=e.amount_minor AND m.approved_at<=now() AND e.amount_minor=res.amount_minor)) OR (outcome_='NO_DEBIT' AND e.amount_minor<>0) THEN RAISE check_violation; END IF;
 IF res.final_journal_id IS NOT NULL THEN
 IF EXISTS(SELECT FROM npay.journals WHERE id=res.final_journal_id AND event_ref=outcome_||'/'||tid) THEN RETURN res.final_journal_id; END IF;
 RAISE check_violation USING MESSAGE='Conflicting final evidence requires reconciliation';
 END IF;
 IF t.status NOT IN ('SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN') THEN RAISE check_violation; END IF;
 target:=CASE outcome_ WHEN 'PAID' THEN npay_private.account(t.organization_id,'CAPACITY_CONSUMED',NULL) ELSE npay_private.account(t.organization_id,'AGENT_AVAILABLE',t.agent_id) END;
 r:=npay_private.move(t.organization_id,actor,tid,outcome_||'/'||tid,npay_private.account(t.organization_id,'AGENT_RESERVED',t.agent_id),target,res.amount_minor,NULL,res.journal_id);
 PERFORM set_config('npay.evidence',eid::text,true);
 UPDATE npay.reservations SET final_journal_id=r.journal_id,version=version+1 WHERE id=res.id;
 UPDATE npay.transfers SET status=CASE outcome_ WHEN 'PAID' THEN 'COMPLETED' ELSE 'DEFINITELY_FAILED' END,version=version+1 WHERE id=tid;
 UPDATE npay.outbox SET state='DONE',lease_until=NULL WHERE transfer_id=tid;
 IF outcome_='PAID' THEN
 PERFORM npay_private.post_provider_debit(t,e,actor,r.journal_id);
 INSERT INTO npay.receipts(organization_id,agent_id,actor_id,source,digest,transfer_id,evidence_id,journal_id,currency,amount_minor)
 SELECT t.organization_id,t.agent_id,actor,e.source,e.digest,t.id,e.id,r.journal_id,q.target_currency,q.receive_minor FROM npay.quotes q WHERE q.id=t.quote_id;
 INSERT INTO npay.commission_accruals(organization_id,agent_id,transfer_id,policy_id,amount_minor)
 SELECT t.organization_id,t.agent_id,tid,p.id,trunc(q.fee_minor*p.commission_factor)::bigint FROM npay.quotes q JOIN npay.policies p ON p.id=q.policy_id WHERE q.id=t.quote_id;
 END IF;
 RETURN r.journal_id;
END $$;
CREATE FUNCTION npay_private.settle_transfer(tid uuid,eid uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT npay_private.finalize(tid,eid,'PAID') $$;
CREATE FUNCTION npay_private.release_reservation(tid uuid,eid uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$ SELECT npay_private.finalize(tid,eid,'NO_DEBIT') $$;
CREATE FUNCTION npay_private.transition_transfer(tid uuid,expected_version integer,eid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; e npay.provider_evidence; actor uuid; dest text;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['worker','reconciler']);PERFORM npay_private.lock_org(t.organization_id);
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid FOR UPDATE;
 SELECT * INTO STRICT e FROM npay.provider_evidence WHERE id=eid AND transfer_id=tid AND verified;
 IF t.status IN ('COMPLETED','DEFINITELY_FAILED','RETURNED','REFUNDED') THEN RETURN t.status; END IF;
 IF t.version<>expected_version OR t.status NOT IN ('SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN') THEN RAISE check_violation; END IF;
 IF e.outcome IN ('PAID','NO_DEBIT') THEN PERFORM npay_private.finalize(tid,eid,e.outcome);
 ELSE
 dest:=CASE WHEN e.outcome='UNKNOWN' THEN 'OUTCOME_UNKNOWN' WHEN e.outcome='ACCEPTED' THEN 'PROVIDER_PENDING' END;
 IF dest IS NULL THEN RAISE check_violation; END IF;
 IF t.status='OUTCOME_UNKNOWN' AND dest='PROVIDER_PENDING' THEN RETURN t.status;END IF;
 PERFORM set_config('npay.evidence',eid::text,true);
 UPDATE npay.transfers SET status=dest,version=version+1 WHERE id=tid;
 INSERT INTO npay.audit_events(organization_id,actor_id,action,subject_id) VALUES(t.organization_id,actor,dest,eid);
 END IF;
 RETURN (SELECT status FROM npay.transfers WHERE id=tid);
END $$;
CREATE FUNCTION npay_private.post_verified_refund(adj uuid,k text) RETURNS npay.post_result LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay.adjustments; t npay.transfers; q npay.quotes; actor uuid; r npay.post_result; res npay.reservations;
BEGIN
 SELECT * INTO STRICT a FROM npay.adjustments WHERE id=adj;
 actor:=npay_private.authorize(a.organization_id,a.agent_id,ARRAY['checker']);PERFORM npay_private.lock_org(a.organization_id);
 r:=npay_private.replay(a.organization_id,actor,k,'adjustment',adj);IF r IS NOT NULL THEN RETURN r;END IF;
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=a.transfer_id FOR UPDATE;
 SELECT * INTO STRICT q FROM npay.quotes WHERE id=t.quote_id; SELECT * INTO STRICT res FROM npay.reservations WHERE transfer_id=t.id;
 IF (a.include_fee AND NOT EXISTS(SELECT FROM npay.policies WHERE id=q.policy_id AND refund_fee_allowed)) OR
 t.status NOT IN ('COMPLETED','RETURNED','REFUNDED') OR actor<>a.checker_id OR
 NOT EXISTS(SELECT FROM npay.principals WHERE id=a.maker_id AND role='maker' AND active) OR
 t.refunded_minor+a.amount_minor>(CASE WHEN a.include_fee THEN q.total_minor ELSE q.send_minor END) OR
 NOT EXISTS(SELECT FROM npay.provider_evidence WHERE id=a.evidence_id AND verified AND transfer_id=t.id AND outcome=a.kind||'_CLEARED' AND currency='AED' AND amount_minor=a.amount_minor)
 OR EXISTS(SELECT FROM npay.settlements s JOIN npay.commission_accruals ca ON ca.id=s.accrual_id WHERE ca.transfer_id=t.id)
 THEN RAISE check_violation;END IF;
 r:=npay_private.move(a.organization_id,actor,adj,a.kind||'/'||adj,npay_private.account(a.organization_id,'CAPACITY_CONSUMED',NULL),npay_private.account(a.organization_id,'AGENT_AVAILABLE',a.agent_id),a.amount_minor,NULL,res.final_journal_id);
 PERFORM npay_private.post_provider_debit(t,(SELECT e FROM npay.provider_evidence e WHERE e.id=a.evidence_id),actor,r.journal_id);
 PERFORM set_config('npay.evidence',a.evidence_id::text,true);
 UPDATE npay.transfers SET refunded_minor=refunded_minor+a.amount_minor,status=CASE a.kind WHEN 'RETURN' THEN 'RETURNED' ELSE 'REFUNDED' END,version=version+1 WHERE id=t.id;
 UPDATE npay.commission_accruals SET version=version+1,reversed_minor=trunc(amount_minor::numeric*(t.refunded_minor+a.amount_minor)/q.total_minor)::bigint WHERE transfer_id=t.id;
 RETURN npay_private.remember(a.organization_id,actor,k,'adjustment',adj,r);
END $$;
GRANT EXECUTE ON FUNCTION npay_private.claim_work() TO npay_worker;
GRANT EXECUTE ON FUNCTION npay_private.settle_transfer(uuid,uuid),npay_private.release_reservation(uuid,uuid),npay_private.transition_transfer(uuid,integer,uuid) TO npay_worker,npay_reconciler;
GRANT EXECUTE ON FUNCTION npay_private.post_verified_refund(uuid,text) TO npay_api;
