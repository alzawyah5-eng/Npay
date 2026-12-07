CREATE FUNCTION npay_private.approve_sandbox_instruction(iid uuid, terms_ text, payment_ text, key_ text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE i npay_private.sandbox_instructions; q npay.quotes; a npay_private.sandbox_approvals; actor uuid;
BEGIN
  SELECT * INTO STRICT i FROM npay_private.sandbox_instructions WHERE id=iid AND organization_id=nullif(current_setting('npay.organization',true),'')::uuid;
  actor:=npay_private.authorize(i.organization_id,i.agent_id,ARRAY['checker']);
  PERFORM npay_private.lock_org(i.organization_id);
  IF actor=i.maker_id OR terms_ IS DISTINCT FROM encode(i.terms_digest,'hex') OR i.payment_digest IS DISTINCT FROM sha256(convert_to(payment_,'UTF8')) THEN RAISE check_violation; END IF;
  SELECT * INTO a FROM npay_private.sandbox_approvals WHERE instruction_id=iid;
  IF FOUND THEN
    IF (a.checker_id,a.approval_key) IS DISTINCT FROM (actor,key_) THEN RAISE unique_violation; END IF;
    RETURN iid;
  END IF;
  SELECT * INTO STRICT q FROM npay.quotes WHERE id=i.quote_id;
  IF q.expires_at<=clock_timestamp() OR NOT npay_private.sandbox_eligible(q,i.beneficiary_version_id) OR
      NOT EXISTS(SELECT FROM npay.principals WHERE id=i.maker_id AND active AND role='maker') THEN RAISE check_violation; END IF;
  INSERT INTO npay_private.sandbox_approvals(organization_id,agent_id,instruction_id,checker_id,approval_key)
    VALUES(i.organization_id,i.agent_id,iid,actor,key_);
  RETURN iid;
END $$;

CREATE FUNCTION npay_private.submit_sandbox_transfer(iid uuid, terms_ text, consent_ text, key_ text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE i npay_private.sandbox_instructions; q npay.quotes; t npay_private.sandbox_transfers; actor uuid; consent_hash bytea;
BEGIN
  SELECT * INTO STRICT i FROM npay_private.sandbox_instructions WHERE id=iid AND npay_private.visible(organization_id,agent_id);
  actor:=npay_private.authorize(i.organization_id,i.agent_id,ARRAY['agent']);
  PERFORM npay_private.lock_org(i.organization_id);
  IF consent_ IS NULL OR consent_ !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' THEN RAISE invalid_parameter_value; END IF;
  consent_hash:=sha256(i.terms_digest||convert_to(consent_,'UTF8'));
  IF terms_ IS DISTINCT FROM encode(i.terms_digest,'hex') THEN RAISE check_violation; END IF;
  SELECT * INTO t FROM npay_private.sandbox_transfers WHERE id=iid;
  IF FOUND THEN
    IF (t.actor_id,t.submit_key,t.consent_digest) IS DISTINCT FROM (actor,key_,consent_hash) THEN RAISE unique_violation; END IF;
    RETURN iid;
  END IF;
  SELECT * INTO STRICT q FROM npay.quotes WHERE id=i.quote_id;
  IF q.expires_at<=clock_timestamp() OR NOT npay_private.sandbox_eligible(q,i.beneficiary_version_id) OR
    NOT EXISTS(SELECT FROM npay_private.sandbox_approvals a JOIN npay.principals checker ON checker.id=a.checker_id AND checker.active AND checker.role='checker'
      JOIN npay.principals maker ON maker.id=i.maker_id AND maker.active AND maker.role='maker' WHERE a.instruction_id=iid AND checker.id<>maker.id) THEN RAISE check_violation; END IF;
  INSERT INTO npay_private.sandbox_transfers(id,organization_id,agent_id,actor_id,submit_key,consent_digest,state)
    SELECT iid,i.organization_id,i.agent_id,actor,key_,consent_hash,'RESERVED'
    FROM npay.agents ag WHERE ag.id=i.agent_id AND ag.limit_minor>=q.total_minor+coalesce((
      SELECT sum(other_q.total_minor) FROM npay_private.sandbox_transfers other
      JOIN npay_private.sandbox_instructions si ON si.id=other.id JOIN npay.quotes other_q ON other_q.id=si.quote_id
      WHERE other.organization_id=i.organization_id AND other.agent_id=i.agent_id AND other.state NOT IN ('CANCELLED','COMPLETED')),0);
  IF NOT FOUND THEN RAISE check_violation; END IF;
  RETURN iid;
END $$;

CREATE FUNCTION npay_private.read_sandbox_transfer(iid uuid)
RETURNS TABLE(id uuid, status text, terms_digest text, route text, beneficiary_id uuid, beneficiary_version integer,
  registration_no text, contact_id text, approval_ref text, network text, currency text, maximum_minor text,
  send_minor text, fee_minor text, recipient_currency text, receive_minor text, expires_at timestamptz,
  request_no uuid, provider_status text, actual_funding_currency text, actual_funding_minor text, actual_fee_currency text, actual_fee_minor text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  RETURN QUERY SELECT i.id, coalesce(t.state,CASE WHEN q.expires_at<=clock_timestamp() THEN 'EXPIRED' WHEN a.id IS NULL THEN 'QUOTED' ELSE 'PAYMENT_VERIFIED' END),
    encode(i.terms_digest,'hex'),i.route,q.beneficiary_id,q.beneficiary_version,i.registration_no,i.contact_id::text,i.approval_ref,i.network,i.funding_currency,i.max_debit_minor::text,
    q.send_minor::text,q.fee_minor::text,q.target_currency::text,q.receive_minor::text,q.expires_at,t.request_no,
    e.provider_status,e.funding_currency,e.funding_minor::text,e.fee_currency,e.fee_minor::text
  FROM npay_private.sandbox_instructions i JOIN npay.quotes q ON q.id=i.quote_id
  JOIN npay.principals p ON p.id=npay_private.principal_id() AND p.active AND p.role IN ('agent','maker','checker')
  LEFT JOIN npay_private.sandbox_approvals a ON a.instruction_id=i.id
  LEFT JOIN npay_private.sandbox_transfers t ON t.id=i.id
  LEFT JOIN npay_private.sandbox_observations e ON e.attempt_id=t.applied_attempt_id
  WHERE i.id=iid AND npay_private.visible(i.organization_id,i.agent_id);
END $$;

-- A committed SUBMIT lease always becomes a QUERY on recovery. One unresolved debit per merchant/currency
-- avoids spending the same observed provider balance twice. Reconciliation can inspect all original observations.
CREATE FUNCTION npay_private.claim_sandbox_transfer(member_ text, routes_ text[], profiles_ text[])
RETURNS TABLE(attempt_id uuid, transfer_id uuid, operation text, request_no uuid, order_no text, route_name text,
  registration_no text, contact_id text, receive_minor text, receive_currency text, funding_currency text,
  maximum_minor text, approval_ref text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=nullif(current_setting('npay.organization',true),'')::uuid;
  actor uuid; i npay_private.sandbox_instructions; t npay_private.sandbox_transfers; q npay.quotes; op text; claim uuid;
BEGIN
  actor:=npay_private.authorize(org,NULL,ARRAY['worker']);
  IF NOT EXISTS(SELECT FROM npay_private.sandbox_merchants m WHERE m.organization_id=org AND m.member_id=member_) THEN RETURN; END IF;
  PERFORM npay_private.lock_org(org);
  SELECT st.* INTO t FROM npay_private.sandbox_transfers st JOIN npay_private.sandbox_instructions si ON si.id=st.id
    WHERE st.organization_id=org AND si.member_id=member_ AND st.next_at<=clock_timestamp()
      AND (st.state IN ('OUTCOME_UNKNOWN','PROVIDER_PENDING') OR
        (st.state='SUBMITTING' AND EXISTS(SELECT FROM npay_private.sandbox_backing_checks bc WHERE bc.transfer_id=st.id)) OR
        (st.state IN ('RESERVED','SUBMITTING') AND EXISTS(SELECT FROM unnest(routes_,profiles_) cfg(route,digest) WHERE cfg.route=si.route AND cfg.digest=si.profile_digest)
          AND NOT EXISTS(SELECT FROM npay_private.sandbox_transfers busy JOIN npay_private.sandbox_instructions bi ON bi.id=busy.id
            WHERE busy.id<>st.id AND bi.member_id=member_ AND bi.funding_currency=si.funding_currency AND busy.state IN ('SUBMITTING','OUTCOME_UNKNOWN','PROVIDER_PENDING','REVIEW'))))
    ORDER BY st.next_at,st.id LIMIT 1 FOR UPDATE OF st;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO STRICT i FROM npay_private.sandbox_instructions WHERE id=t.id;
  SELECT * INTO STRICT q FROM npay.quotes WHERE id=i.quote_id;
  op:=CASE WHEN t.state IN ('RESERVED','SUBMITTING') AND NOT EXISTS(
    SELECT FROM npay_private.sandbox_backing_checks bc WHERE bc.transfer_id=t.id) THEN 'SUBMIT' ELSE 'QUERY' END;
  IF op='SUBMIT' AND (q.expires_at<=clock_timestamp() OR NOT npay_private.sandbox_eligible(q,i.beneficiary_version_id) OR
    NOT EXISTS(SELECT FROM npay_private.sandbox_approvals a JOIN npay.principals p ON p.id=a.checker_id AND p.role='checker' AND p.active
      JOIN npay.principals m ON m.id=i.maker_id AND m.role='maker' AND m.active
      JOIN npay.principals agent ON agent.id=t.actor_id AND agent.role='agent' AND agent.active AND agent.agent_id=t.agent_id
      WHERE a.instruction_id=i.id)) THEN
    UPDATE npay_private.sandbox_transfers SET state='CANCELLED',version=version+1 WHERE id=t.id;
    RETURN;
  END IF;
  INSERT INTO npay_private.sandbox_attempts(organization_id,agent_id,transfer_id,actor_id,operation)
    VALUES(org,t.agent_id,t.id,actor,op) RETURNING id INTO claim;
  UPDATE npay_private.sandbox_transfers SET lease_id=claim,next_at=clock_timestamp()+interval '90 seconds',
    state=CASE WHEN op='SUBMIT' THEN 'SUBMITTING' ELSE state END, version=version+1 WHERE id=t.id;
  RETURN QUERY SELECT claim,t.id,op,t.request_no,t.order_no,i.route,i.registration_no,i.contact_id::text,q.receive_minor::text,q.target_currency,
    i.funding_currency,i.max_debit_minor::text,i.approval_ref,q.expires_at;
END $$;

CREATE FUNCTION npay_private.arm_sandbox_submission(claim uuid, currency_ text, available_ bigint, provider_time_ text, observed_ timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay_private.sandbox_attempts; t npay_private.sandbox_transfers; i npay_private.sandbox_instructions; q npay.quotes; actor uuid;
BEGIN
  SELECT * INTO STRICT a FROM npay_private.sandbox_attempts WHERE id=claim AND organization_id=nullif(current_setting('npay.organization',true),'')::uuid;
  actor:=npay_private.authorize(a.organization_id,NULL,ARRAY['worker']);
  PERFORM npay_private.lock_org(a.organization_id);
  SELECT * INTO STRICT t FROM npay_private.sandbox_transfers WHERE id=a.transfer_id FOR UPDATE;
  SELECT * INTO STRICT i FROM npay_private.sandbox_instructions WHERE id=t.id;
  SELECT * INTO STRICT q FROM npay.quotes WHERE id=i.quote_id;
  IF a.operation<>'SUBMIT' OR a.actor_id<>actor OR t.state<>'SUBMITTING' OR t.lease_id IS DISTINCT FROM claim OR t.next_at<=clock_timestamp()
    OR q.expires_at<=clock_timestamp() OR currency_ IS DISTINCT FROM i.funding_currency OR available_ IS NULL OR available_<i.max_debit_minor
    OR observed_ IS NULL OR observed_ NOT BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()+interval '2 seconds'
    OR provider_time_ IS NULL OR length(provider_time_) NOT BETWEEN 1 AND 64 OR NOT npay_private.sandbox_eligible(q,i.beneficiary_version_id)
    OR NOT EXISTS(SELECT FROM npay_private.sandbox_approvals ap JOIN npay.principals checker ON checker.id=ap.checker_id AND checker.active AND checker.role='checker'
      JOIN npay.principals maker ON maker.id=i.maker_id AND maker.active AND maker.role='maker'
      JOIN npay.principals agent ON agent.id=t.actor_id AND agent.active AND agent.role='agent' AND agent.agent_id=t.agent_id WHERE ap.instruction_id=t.id)
    THEN RETURN false; END IF;
  INSERT INTO npay_private.sandbox_backing_checks(organization_id,agent_id,transfer_id,attempt_id,actor_id,currency,available_minor,provider_time,observed_at,digest)
  VALUES(a.organization_id,a.agent_id,t.id,claim,actor,currency_,available_,provider_time_,observed_,
    sha256(convert_to(jsonb_build_array(claim,i.member_id,currency_,available_,provider_time_,extract(epoch FROM observed_))::text,'UTF8')))
  ON CONFLICT(transfer_id) DO NOTHING;
  RETURN FOUND;
END $$;

CREATE FUNCTION npay_private.record_sandbox_result(claim uuid, kind_ text, order_ text, status_ text, contact_ text, network_ text,
  funding_ text, debit_ bigint, received_ text, amount_ bigint, fee_currency_ text, fee_ bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a npay_private.sandbox_attempts; t npay_private.sandbox_transfers; i npay_private.sandbox_instructions;
  q npay.quotes; actor uuid; hash_ bytea; prior bytea; next_state text; armed boolean;
BEGIN
  SELECT * INTO STRICT a FROM npay_private.sandbox_attempts WHERE id=claim AND organization_id=nullif(current_setting('npay.organization',true),'')::uuid;
  actor:=npay_private.authorize(a.organization_id,NULL,ARRAY['worker']);
  PERFORM npay_private.lock_org(a.organization_id);
  IF kind_ NOT IN ('ACCEPTED','UNKNOWN','NOT_SENT','OBSERVED') OR kind_ IS NULL OR
     ((kind_='OBSERVED') AND (a.operation<>'QUERY' OR status_ IS NULL OR order_ IS NULL OR debit_ IS NULL OR amount_ IS NULL OR fee_ IS NULL)) OR
     (kind_='ACCEPTED' AND (a.operation<>'SUBMIT' OR order_ IS NULL)) OR (kind_='NOT_SENT' AND a.operation<>'SUBMIT') OR
     length(order_)>64 OR length(status_)>48 OR length(contact_)>64 OR length(network_)>64 OR
     length(funding_)>3 OR length(received_)>3 OR length(fee_currency_)>3 THEN RAISE invalid_parameter_value; END IF;
  hash_:=sha256(convert_to(jsonb_build_array(claim,kind_,order_,status_,contact_,network_,funding_,debit_,received_,amount_,fee_currency_,fee_)::text,'UTF8'));
  SELECT digest INTO prior FROM npay_private.sandbox_observations WHERE attempt_id=claim;
  IF FOUND THEN IF prior<>hash_ THEN RAISE unique_violation; END IF; RETURN; END IF;
  SELECT * INTO STRICT t FROM npay_private.sandbox_transfers WHERE id=a.transfer_id FOR UPDATE;
  SELECT * INTO STRICT i FROM npay_private.sandbox_instructions WHERE id=t.id;
  SELECT * INTO STRICT q FROM npay.quotes WHERE id=i.quote_id;
  INSERT INTO npay_private.sandbox_observations(organization_id,agent_id,transfer_id,attempt_id,actor_id,kind,order_no,provider_status,contact_id,network,
    funding_currency,funding_minor,received_currency,received_minor,fee_currency,fee_minor,digest)
    VALUES(a.organization_id,a.agent_id,t.id,claim,actor,kind_,order_,status_,contact_,network_,funding_,debit_,received_,amount_,fee_currency_,fee_,hash_);
  IF t.lease_id IS DISTINCT FROM claim THEN RETURN; END IF;
  SELECT EXISTS(SELECT FROM npay_private.sandbox_backing_checks bc WHERE bc.transfer_id=t.id) INTO armed;
  IF kind_ IN ('ACCEPTED','OBSERVED') AND NOT armed THEN RAISE check_violation; END IF;
  next_state:=CASE WHEN kind_='NOT_SENT' AND NOT armed THEN 'CANCELLED' WHEN kind_='ACCEPTED' THEN 'PROVIDER_PENDING'
    WHEN NOT armed THEN 'RESERVED' ELSE 'OUTCOME_UNKNOWN' END;
  IF kind_='OBSERVED' THEN
    IF (contact_,network_,funding_,received_,fee_currency_) IS DISTINCT FROM (i.contact_id::text,i.network,i.funding_currency,q.target_currency,i.funding_currency)
       OR amount_<>q.receive_minor OR debit_<=0 OR debit_::numeric+fee_>i.max_debit_minor THEN next_state:='REVIEW';
    ELSIF status_='Success' THEN next_state:='COMPLETED';
    ELSIF status_='Processing' THEN next_state:='PROVIDER_PENDING';
    ELSE next_state:='REVIEW'; END IF;
  END IF;
  IF order_ IS NOT NULL AND ((t.order_no IS NOT NULL AND t.order_no<>order_) OR
    EXISTS(SELECT FROM npay_private.sandbox_transfers other WHERE other.organization_id=t.organization_id AND other.id<>t.id AND other.order_no=order_)) THEN
    next_state:='REVIEW'; order_:=NULL;
  END IF;
  UPDATE npay_private.sandbox_transfers SET state=next_state,order_no=coalesce(t.order_no,order_),lease_id=NULL,
    applied_attempt_id=CASE WHEN kind_='OBSERVED' THEN claim ELSE applied_attempt_id END,
    next_at=clock_timestamp()+interval '30 seconds',version=version+1 WHERE id=t.id;
END $$;

REVOKE ALL ON FUNCTION npay_private.prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text),
  npay_private.approve_sandbox_instruction(uuid,text,text,text),npay_private.submit_sandbox_transfer(uuid,text,text,text),
  npay_private.read_sandbox_transfer(uuid),npay_private.claim_sandbox_transfer(text,text[],text[]),
  npay_private.arm_sandbox_submission(uuid,text,bigint,text,timestamptz),
  npay_private.record_sandbox_result(uuid,text,text,text,text,text,text,bigint,text,bigint,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text),
  npay_private.approve_sandbox_instruction(uuid,text,text,text),npay_private.submit_sandbox_transfer(uuid,text,text,text),
  npay_private.read_sandbox_transfer(uuid) TO npay_api;
GRANT EXECUTE ON FUNCTION npay_private.claim_sandbox_transfer(text,text[],text[]),
  npay_private.arm_sandbox_submission(uuid,text,bigint,text,timestamptz),
  npay_private.record_sandbox_result(uuid,text,text,text,text,text,text,bigint,text,bigint,text,bigint) TO npay_worker;
