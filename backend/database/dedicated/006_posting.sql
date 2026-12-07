CREATE TYPE npay.post_result AS (journal_id uuid,balance_minor bigint);

-- All commands lock the organization first. Account row locks follow UUID order.
CREATE FUNCTION npay_private.lock_org(o uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN PERFORM id FROM npay.organizations WHERE id=o FOR UPDATE;
 IF NOT FOUND THEN RAISE no_data_found; END IF;
END $$;
CREATE FUNCTION npay_private.fresh_snapshot(o uuid,extra bigint DEFAULT 0) RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE snapshot npay.balance_snapshots; held numeric; consumed numeric; reflected numeric;
BEGIN
 IF EXISTS(SELECT FROM npay.organizations WHERE id=o AND frozen) OR EXISTS(SELECT FROM npay.reconciliation_items WHERE organization_id=o AND resolved_at IS NULL)
 THEN RAISE check_violation USING MESSAGE='Reconciliation freeze'; END IF;
 SELECT * INTO STRICT snapshot FROM npay.balance_snapshots WHERE organization_id=o ORDER BY as_of DESC,created_at DESC,id DESC LIMIT 1;
 SELECT coalesce(sum(balance_minor) FILTER(WHERE code IN ('AGENT_AVAILABLE','AGENT_RESERVED','TREASURY_AVAILABLE')),0),
 coalesce(sum(balance_minor) FILTER(WHERE code='CAPACITY_CONSUMED'),0) INTO held,consumed FROM npay.ledger_accounts WHERE organization_id=o AND book='CAPACITY';
 SELECT coalesce(sum(s.reflected_minor),0) INTO reflected FROM npay.snapshot_reservations s
 JOIN npay.reservations r ON r.id=s.reservation_id LEFT JOIN npay.journals j ON j.id=r.final_journal_id
 WHERE s.snapshot_id=snapshot.id AND r.created_at<=snapshot.as_of AND s.reflected_minor<=r.amount_minor
 AND (j.id IS NULL OR (j.created_at>snapshot.as_of AND j.event_ref LIKE 'PAID/%'));
 IF EXISTS(SELECT FROM npay.snapshot_reservations sr JOIN npay.reservations r ON r.id=sr.reservation_id
 LEFT JOIN npay.journals j ON j.id=r.final_journal_id WHERE sr.snapshot_id=snapshot.id AND
 (r.created_at>snapshot.as_of OR sr.reflected_minor>r.amount_minor OR j.created_at<=snapshot.as_of))
 OR snapshot.settled_watermark<>(SELECT coalesce(sum(e.signed_minor),0) FROM npay.entries e JOIN npay.ledger_accounts a ON a.id=e.account_id
 WHERE a.organization_id=o AND a.code='CAPACITY_CONSUMED' AND a.book='CAPACITY' AND e.created_at<=snapshot.as_of)
 OR snapshot.as_of NOT BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp()
 OR snapshot.settled_watermark>consumed OR held+extra>snapshot.available_minor+reflected-(consumed-snapshot.settled_watermark)
 THEN RAISE check_violation USING MESSAGE='Insufficient, stale or ambiguous backing'; END IF;
 RETURN snapshot.id;
END $$;
CREATE FUNCTION npay_private.account(o uuid,code_ text,agent uuid) RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT id FROM npay.ledger_accounts WHERE organization_id=o AND book='CAPACITY' AND currency='AED' AND code=code_ AND agent_id IS NOT DISTINCT FROM agent
$$;
CREATE FUNCTION npay_private.move(o uuid,actor uuid,subject uuid,event text,source uuid,target uuid,amount npay.positive_minor,snapshot uuid,original uuid DEFAULT NULL)
RETURNS npay.post_result LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE j uuid; balance bigint; src npay.ledger_accounts; dst npay.ledger_accounts;
BEGIN
 IF source IS NULL OR target IS NULL OR source=target OR amount IS NULL THEN RAISE check_violation; END IF;
 PERFORM id FROM npay.ledger_accounts WHERE organization_id=o AND id IN(source,target) ORDER BY id FOR UPDATE;
 SELECT * INTO STRICT src FROM npay.ledger_accounts WHERE id=source AND organization_id=o;
 SELECT * INTO STRICT dst FROM npay.ledger_accounts WHERE id=target AND organization_id=o;
 IF src.book<>dst.book OR src.currency<>dst.currency THEN RAISE check_violation; END IF;
 INSERT INTO npay.journals(organization_id,book,event_ref,actor_id,subject_id,backing_snapshot_id,reverses_id)
 VALUES(o,src.book,event,actor,subject,snapshot,original) RETURNING id INTO j;
 INSERT INTO npay.entries(organization_id,journal_id,account_id,book,currency,signed_minor)
 VALUES(o,j,source,src.book,src.currency,-amount),(o,j,target,dst.book,dst.currency,amount);
 UPDATE npay.ledger_accounts SET balance_minor=balance_minor+CASE WHEN code IN ('CAPACITY_SOURCE','OPENING_EQUITY') THEN amount ELSE -amount END, version=version+1 WHERE id=source;
 UPDATE npay.ledger_accounts SET balance_minor=balance_minor+amount,version=version+1 WHERE id=target RETURNING balance_minor INTO balance;
 INSERT INTO npay.audit_events(organization_id,actor_id,action,subject_id,journal_id) VALUES(o,actor,event,subject,j);
 RETURN (j,balance)::npay.post_result;
END $$;

CREATE FUNCTION npay_private.replay(o uuid,actor uuid,k text,cmd text,subject uuid) RETURNS npay.post_result LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE r npay.command_results;
BEGIN
 IF k IS NULL OR length(k) NOT BETWEEN 8 AND 128 THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO r FROM npay.command_results WHERE organization_id=o AND actor_id=actor AND key=k;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF r.command<>cmd OR r.subject_id<>subject THEN RAISE unique_violation USING MESSAGE='Conflicting business intent'; END IF;
 RETURN (r.journal_id,r.balance_minor)::npay.post_result;
END $$;
CREATE FUNCTION npay_private.remember(o uuid,actor uuid,k text,cmd text,subject uuid,r npay.post_result) RETURNS npay.post_result LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
 INSERT INTO npay.command_results(organization_id,actor_id,key,command,subject_id,journal_id,balance_minor)
 VALUES(o,actor,k,cmd,subject,r.journal_id,r.balance_minor) RETURNING journal_id,balance_minor
$$;
CREATE FUNCTION npay_private.issue_capacity(e uuid,k text) RETURNS npay.post_result LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE f npay.funding_evidence; actor uuid; r npay.post_result; snap uuid;
BEGIN
 SELECT * INTO STRICT f FROM npay.funding_evidence WHERE id=e;
 actor:=npay_private.authorize(f.organization_id,NULL,ARRAY['checker']); PERFORM npay_private.lock_org(f.organization_id);
 r:=npay_private.replay(f.organization_id,actor,k,'issue',e); IF r IS NOT NULL THEN RETURN r; END IF;
 IF f.checker_id<>actor OR NOT EXISTS(SELECT FROM npay.principals WHERE id=f.actor_id AND role='maker' AND active)
 OR f.verified_at NOT BETWEEN now()-interval '1 day' AND now() THEN RAISE insufficient_privilege; END IF;
 snap:=npay_private.fresh_snapshot(f.organization_id,f.amount_minor);
 r:=npay_private.move(f.organization_id,actor,e,'issue/'||e,npay_private.account(f.organization_id,'CAPACITY_SOURCE',NULL),npay_private.account(f.organization_id,'TREASURY_AVAILABLE',NULL),f.amount_minor,snap);
 RETURN npay_private.remember(f.organization_id,actor,k,'issue',e,r);
END $$;
CREATE FUNCTION npay_private.post_allocation(intent uuid,k text) RETURNS npay.post_result LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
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
 snap:=npay_private.fresh_snapshot(a.organization_id); treasury:=npay_private.account(a.organization_id,'TREASURY_AVAILABLE',NULL);wallet:=npay_private.account(a.organization_id,'AGENT_AVAILABLE',a.agent_id);
 r:=npay_private.move(a.organization_id,actor,intent,'allocation/'||intent,CASE a.kind WHEN 'ALLOCATE' THEN treasury ELSE wallet END,CASE a.kind WHEN 'ALLOCATE' THEN wallet ELSE treasury END,a.amount_minor,snap);
 UPDATE npay.allocations SET status='POSTED',version=version+1 WHERE id=intent;
 UPDATE npay.topup_requests SET status='POSTED',version=version+1 WHERE id=a.topup_id;
 RETURN npay_private.remember(a.organization_id,actor,k,'allocation',intent,r);
END $$;
CREATE FUNCTION npay_private.reserve_transfer(tid uuid,k text) RETURNS npay.post_result LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; q npay.quotes; actor uuid; r npay.post_result; snap uuid;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['agent']);PERFORM npay_private.lock_org(t.organization_id);
 r:=npay_private.replay(t.organization_id,actor,k,'reserve',tid);IF r IS NOT NULL THEN RETURN r;END IF;
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid FOR UPDATE;
 SELECT * INTO STRICT q FROM npay.quotes WHERE id=t.quote_id;
 IF t.status<>'PAYMENT_VERIFIED' OR q.expires_at<=clock_timestamp() OR t.created_by<>actor OR NOT EXISTS(
 SELECT FROM npay.agents a JOIN npay.customers c ON c.agent_id=a.id JOIN npay.kyc_cases kc ON kc.customer_id=c.id
 JOIN npay.beneficiaries b ON b.customer_id=c.id JOIN npay.policies p ON p.id=q.policy_id
 WHERE a.id=t.agent_id AND a.status='ACTIVE' AND a.limit_minor>=q.total_minor AND c.id=q.customer_id AND c.consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL
 AND kc.id=q.case_id AND kc.status='APPROVED' AND kc.valid_until>=current_date AND kc.issued_on<=current_date AND kc.verified_at IS NOT NULL AND kc.screening_clear
 AND EXISTS(SELECT FROM npay.principals WHERE id=kc.reviewer_id AND role='compliance' AND active)
 AND NOT EXISTS(SELECT FROM npay.kyc_cases newer WHERE newer.customer_id=c.id AND newer.version>kc.version)
 AND (SELECT count(*) FROM npay.kyc_documents WHERE case_id=kc.id AND quality_pass)=2
 AND (SELECT count(*) FROM npay.identity_checks WHERE case_id=kc.id AND passed)=3
 AND b.id=q.beneficiary_id AND b.version=q.beneficiary_version AND b.route=p.route AND p.limit_minor>=q.send_minor
 AND EXISTS(SELECT FROM npay.provider_capabilities pc WHERE pc.organization_id=t.organization_id AND pc.route=p.route AND pc.approved_at<=now())
 AND q.target_currency=CASE p.route WHEN 'BDT_BKASH' THEN 'BDT' ELSE 'PHP' END AND round(q.send_minor*p.rate)=q.receive_minor AND p.fee_minor=q.fee_minor)
 OR NOT EXISTS(SELECT FROM npay.consents WHERE quote_id=q.id AND actor_id=actor)
 OR NOT EXISTS(SELECT FROM npay.payment_evidence pe JOIN npay.principals p ON p.id=pe.actor_id WHERE pe.quote_id=q.id AND pe.verified AND pe.amount_minor=q.total_minor AND p.role IN ('maker','checker') AND p.id<>actor)
 OR EXISTS(SELECT FROM npay.holds WHERE agent_id=t.agent_id AND active AND (transfer_id IS NULL OR transfer_id=tid))
 THEN RAISE check_violation USING MESSAGE='Transfer prerequisites failed';END IF;
 snap:=npay_private.fresh_snapshot(t.organization_id);
 r:=npay_private.move(t.organization_id,actor,tid,'reserve/'||tid,npay_private.account(t.organization_id,'AGENT_AVAILABLE',t.agent_id),npay_private.account(t.organization_id,'AGENT_RESERVED',t.agent_id),q.total_minor,snap);
 INSERT INTO npay.reservations(organization_id,agent_id,transfer_id,journal_id,amount_minor) VALUES(t.organization_id,t.agent_id,tid,r.journal_id,q.total_minor);
 INSERT INTO npay.outbox(organization_id,agent_id,transfer_id,state) VALUES(t.organization_id,t.agent_id,tid,'SUBMIT');
 UPDATE npay.transfers SET status='RESERVED',version=version+1 WHERE id=tid;
 RETURN npay_private.remember(t.organization_id,actor,k,'reserve',tid,r);
END $$;
GRANT EXECUTE ON FUNCTION npay_private.issue_capacity(uuid,text),npay_private.post_allocation(uuid,text),npay_private.reserve_transfer(uuid,text) TO npay_api;
