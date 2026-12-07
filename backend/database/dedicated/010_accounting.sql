-- Accounting is limited to the explicitly approved same-currency local policy.
CREATE TABLE npay.settlement_postings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 journal_id uuid NOT NULL UNIQUE,capacity_journal_id uuid UNIQUE,actor_id uuid NOT NULL,
 provider_evidence_id uuid UNIQUE,statement_id uuid UNIQUE,funding_id uuid UNIQUE,
 FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,capacity_journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,provider_evidence_id) REFERENCES npay.provider_evidence(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,statement_id) REFERENCES npay.provider_statements(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,funding_id) REFERENCES npay.funding_evidence(organization_id,id) ON DELETE RESTRICT,
 CHECK((provider_evidence_id IS NOT NULL AND capacity_journal_id IS NOT NULL AND statement_id IS NULL AND funding_id IS NULL) OR
 (provider_evidence_id IS NULL AND capacity_journal_id IS NULL AND statement_id IS NOT NULL AND funding_id IS NOT NULL)));
ALTER TABLE npay.settlement_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.settlement_postings FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.settlement_postings TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.settlement_postings TO npay_reconciler USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
GRANT SELECT ON npay.settlement_postings TO npay_reconciler;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.settlement_postings FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE FUNCTION npay_private.settlement_account(o uuid,ccy text,kind text) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT id FROM npay.ledger_accounts WHERE organization_id=o AND agent_id IS NULL AND book='SETTLEMENT' AND currency=ccy AND code=kind
$$;
CREATE FUNCTION npay_private.post_settlement_opening(fid uuid,sid uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE f npay.funding_evidence; s npay.provider_statements; actor uuid; r npay.post_result; prior uuid;
BEGIN
 SELECT * INTO STRICT f FROM npay.funding_evidence WHERE id=fid;
 actor:=npay_private.authorize(f.organization_id,NULL,ARRAY['checker']);PERFORM npay_private.lock_org(f.organization_id);
 SELECT journal_id INTO prior FROM npay.settlement_postings WHERE funding_id=fid AND statement_id=sid;
 IF FOUND THEN RETURN prior;END IF;
 SELECT * INTO STRICT s FROM npay.provider_statements WHERE organization_id=f.organization_id AND id=sid AND booked_at<=now();
 IF s.direction<>'CREDIT' OR s.currency<>'AED' OR s.amount_minor<>f.amount_minor OR actor<>f.checker_id OR
 NOT EXISTS(SELECT FROM npay.principals WHERE id=f.actor_id AND role='maker' AND active)
 THEN RAISE check_violation;END IF;
 r:=npay_private.move(f.organization_id,actor,fid,'opening/'||sid,npay_private.settlement_account(f.organization_id,s.currency,'OPENING_EQUITY'),npay_private.settlement_account(f.organization_id,s.currency,'PROVIDER_CASH'),s.amount_minor,NULL);
 INSERT INTO npay.settlement_postings(organization_id,journal_id,actor_id,statement_id,funding_id) VALUES(f.organization_id,r.journal_id,actor,sid,fid);
 RETURN r.journal_id;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.post_settlement_opening(uuid,uuid) TO npay_api;

CREATE FUNCTION npay_private.post_provider_debit(t npay.transfers,e npay.provider_evidence,actor uuid,linked uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE r npay.post_result; cash_account uuid; expense_account uuid;
BEGIN
 IF NOT e.verified OR e.transfer_id<>t.id OR e.currency<>'AED' OR e.outcome NOT IN ('PAID','RETURN_CLEARED','REFUND_CLEARED') THEN RAISE check_violation;END IF;
 cash_account:=npay_private.settlement_account(t.organization_id,e.currency,'PROVIDER_CASH');
 expense_account:=npay_private.settlement_account(t.organization_id,e.currency,'PAYOUT_EXPENSE');
 IF e.outcome='PAID' THEN
 r:=npay_private.move(t.organization_id,actor,t.id,'actual/'||e.id,cash_account,expense_account,e.amount_minor,NULL);
 ELSE
 r:=npay_private.move(t.organization_id,actor,t.id,'actual/'||e.id,expense_account,cash_account,e.amount_minor,NULL);
 END IF;
 INSERT INTO npay.settlement_postings(organization_id,journal_id,actor_id,provider_evidence_id,capacity_journal_id) VALUES(t.organization_id,r.journal_id,actor,e.id,linked);
 RETURN r.journal_id;
END $$;

CREATE FUNCTION npay_private.transfer_history() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE who uuid:=coalesce(npay_private.principal_id(),NEW.created_by); evidence uuid:=nullif(current_setting('npay.evidence',true),'')::uuid;
BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO npay.transfer_events(organization_id,agent_id,actor_id,source,digest,transfer_id,transfer_version,state,correlation_id,provider_evidence_id)
 VALUES(NEW.organization_id,NEW.agent_id,who,'TRANSFER_COMMAND',sha256(uuid_send(NEW.id)||int4send(NEW.version)||convert_to(NEW.status,'UTF8')),NEW.id,NEW.version,NEW.status,NEW.provider_ref,evidence);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transfer_history AFTER INSERT OR UPDATE ON npay.transfers FOR EACH ROW EXECUTE FUNCTION npay_private.transfer_history();

CREATE FUNCTION npay_private.approve_allocation(intent uuid,expected_version integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay.allocations; actor uuid;
BEGIN
 SELECT * INTO STRICT a FROM npay.allocations WHERE id=intent;
 actor:=npay_private.authorize(a.organization_id,a.agent_id,ARRAY['checker']);PERFORM npay_private.lock_org(a.organization_id);
 SELECT * INTO STRICT a FROM npay.allocations WHERE id=intent FOR UPDATE;
 IF a.status<>'REQUESTED' OR a.maker_id=actor OR a.version<>expected_version THEN RAISE check_violation;END IF;
 UPDATE npay.allocations SET status='APPROVED',checker_id=actor,version=version+1 WHERE id=intent;
 UPDATE npay.topup_requests SET status='APPROVED',version=version+1 WHERE id=a.topup_id AND status='IN_REVIEW';
 INSERT INTO npay.approval_actions(organization_id,agent_id,actor_id,source,digest,allocation_id,action,intent_version)
 VALUES(a.organization_id,a.agent_id,actor,'FINANCE_APPROVAL',sha256(uuid_send(intent)||int8send(a.amount_minor)||uuid_send(actor)),intent,'APPROVED',a.version+1);
 RETURN a.version+1;
END $$;
CREATE FUNCTION npay_private.request_allocation(intent uuid,agent uuid,kind_ text,amount npay.positive_minor,topup uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay.agents; actor uuid; prior npay.allocations;
BEGIN
 SELECT * INTO STRICT a FROM npay.agents WHERE id=agent AND status='ACTIVE';actor:=npay_private.authorize(a.organization_id,agent,ARRAY['maker']);PERFORM npay_private.lock_org(a.organization_id);
 SELECT * INTO prior FROM npay.allocations WHERE id=intent;
 IF FOUND THEN IF (prior.organization_id,prior.agent_id,prior.maker_id,prior.kind,prior.amount_minor,prior.topup_id) IS DISTINCT FROM (a.organization_id,agent,actor,kind_,amount,topup) THEN RAISE unique_violation; END IF;RETURN intent;END IF;
 IF topup IS NOT NULL THEN
 UPDATE npay.topup_requests SET status='IN_REVIEW',version=version+1 WHERE id=topup AND agent_id=agent AND status='REQUESTED' AND amount_minor=amount AND kind_='ALLOCATE';
 IF NOT FOUND THEN RAISE check_violation;END IF;END IF;
 INSERT INTO npay.allocations(id,organization_id,agent_id,kind,amount_minor,maker_id,status,topup_id) VALUES(intent,a.organization_id,agent,kind_,amount,actor,'REQUESTED',topup);
 INSERT INTO npay.approval_actions(organization_id,agent_id,actor_id,source,digest,allocation_id,action,intent_version) VALUES(a.organization_id,agent,actor,'FINANCE_REQUEST',sha256(uuid_send(intent)||int8send(amount)||uuid_send(actor)),intent,'REQUESTED',1);
 RETURN intent;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.request_allocation(uuid,uuid,text,npay.positive_minor,uuid),npay_private.approve_allocation(uuid,integer) TO npay_api;

-- The backend adapter submits authenticated mock observations. The service role
-- must resolve the existing provider request, and can never insert ledger rows.
CREATE FUNCTION npay_private.record_observation(ref uuid,event text,outcome_ text,ccy text,minor bigint,content_hash bytea) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; p uuid; actor uuid; e npay.provider_evidence;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE provider_ref=ref;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['worker','reconciler']);PERFORM npay_private.lock_org(t.organization_id);
 SELECT id INTO STRICT p FROM npay.provider_accounts WHERE organization_id=t.organization_id;
 IF length(event) NOT BETWEEN 1 AND 128 OR content_hash IS NULL OR octet_length(content_hash)<>32 THEN RAISE invalid_parameter_value;END IF;
 SELECT * INTO e FROM npay.provider_evidence WHERE provider_id=p AND event_ref=event;
 IF FOUND THEN IF (e.transfer_id,e.outcome,e.currency,e.amount_minor,e.digest) IS DISTINCT FROM (t.id,outcome_,ccy,minor,content_hash) THEN RAISE unique_violation;END IF;RETURN e.id;END IF;
 INSERT INTO npay.provider_evidence(organization_id,agent_id,transfer_id,provider_id,event_ref,outcome,currency,amount_minor,verified,actor_id,source,digest)
 VALUES(t.organization_id,t.agent_id,t.id,p,event,outcome_,ccy,minor,true,actor,'AUTHENTICATED_LOCAL_MOCK',content_hash) RETURNING id INTO p;
 RETURN p;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.record_observation(uuid,text,text,text,bigint,bytea) TO npay_worker,npay_reconciler;
