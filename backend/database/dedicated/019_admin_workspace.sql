-- The web login identifies a single installed workspace. Finance/compliance authority
-- comes independently from an unexpired ledger session on each command.
CREATE TABLE npay_private.dashboard_scopes (
  admin_id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES npay.organizations ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), installed_by name NOT NULL DEFAULT session_user
);
CREATE TABLE npay_private.dashboard_agents (
  account_id uuid PRIMARY KEY, organization_id uuid NOT NULL, agent_id uuid NOT NULL UNIQUE,
  principal_id uuid NOT NULL UNIQUE, enrolled_by uuid NOT NULL REFERENCES npay_private.dashboard_scopes ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,principal_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_private.dashboard_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES npay.organizations ON DELETE RESTRICT,
  admin_id uuid NOT NULL REFERENCES npay_private.dashboard_scopes ON DELETE RESTRICT,
  actor_id uuid, subject_id uuid NOT NULL, action text NOT NULL, reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE INDEX dashboard_events_subject ON npay_private.dashboard_events(organization_id,subject_id,created_at);
ALTER TABLE npay_private.dashboard_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.dashboard_scopes FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.dashboard_scopes TO npay_owner USING(true) WITH CHECK(true);
ALTER TABLE npay_private.dashboard_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.dashboard_agents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.dashboard_agents TO npay_owner USING(true) WITH CHECK(true);
ALTER TABLE npay_private.dashboard_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.dashboard_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.dashboard_events TO npay_owner USING(true) WITH CHECK(true);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_private.dashboard_events FOR EACH STATEMENT EXECUTE FUNCTION npay_private.immutable();

CREATE FUNCTION npay_private.dashboard_org(admin_ uuid) RETURNS uuid LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid;
BEGIN
  IF session_user <> 'npay_accounts' THEN RAISE insufficient_privilege; END IF;
  SELECT organization_id INTO STRICT org FROM npay_private.dashboard_scopes WHERE admin_id=admin_;
  RETURN org;
END $$;

CREATE FUNCTION npay_private.dashboard_read(admin_ uuid,section_ text,before_ timestamptz,after_id_ uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); items jsonb; extra jsonb:='{}';
BEGIN
  IF section_='wallets' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT a.id,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",a.code,a.status,a.limit_minor::text AS "limitMinor",m.account_id AS "accountId",
        w.balance_minor::text AS "availableMinor",h.balance_minor::text AS "reservedMinor"
      FROM npay.agents a LEFT JOIN npay_private.dashboard_agents m ON m.organization_id=org AND m.agent_id=a.id
      LEFT JOIN npay.ledger_accounts w ON w.organization_id=org AND w.agent_id=a.id AND w.code='AGENT_AVAILABLE' AND w.book='CAPACITY'
      LEFT JOIN npay.ledger_accounts h ON h.organization_id=org AND h.agent_id=a.id AND h.code='AGENT_RESERVED' AND h.book='CAPACITY'
      WHERE a.organization_id=org AND (before_ IS NULL OR (a.created_at,a.id)<(before_,after_id_)) ORDER BY a.created_at DESC,a.id DESC LIMIT 51) r;
    SELECT jsonb_build_object('treasuryMinor',(SELECT balance_minor::text FROM npay.ledger_accounts WHERE organization_id=org AND book='CAPACITY' AND code='TREASURY_AVAILABLE'),
      'branches',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') FROM npay.branches WHERE organization_id=org)) INTO extra;
  ELSIF section_='topups' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT t.id,a.code AS agent,to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",t.amount_minor::text AS "amountMinor",t.status,t.version,
        v.id AS "allocationId",v.version AS "allocationVersion",n.journal_id AS "journalId"
      FROM npay.topup_requests t JOIN npay.agents a ON a.id=t.agent_id
      LEFT JOIN npay.allocations v ON v.topup_id=t.id LEFT JOIN npay.allocation_notifications n ON n.allocation_id=v.id
      WHERE t.organization_id=org AND (before_ IS NULL OR (t.created_at,t.id)<(before_,after_id_)) ORDER BY t.created_at DESC,t.id DESC LIMIT 51) r;
  ELSIF section_='customers' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT c.id,right(c.uin::text,8) AS "uinSuffix",a.code AS agent,to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
        c.phone_verified_at IS NOT NULL AS "phoneVerified",c.consent_at IS NOT NULL AS "hasConsent",k.status,k.id AS "caseId"
      FROM npay.customers c JOIN npay.agents a ON a.id=c.agent_id LEFT JOIN LATERAL (
        SELECT kc.id,kc.status FROM npay.kyc_cases kc WHERE kc.customer_id=c.id ORDER BY kc.created_at DESC,kc.id DESC LIMIT 1
      ) k ON true WHERE c.organization_id=org AND (before_ IS NULL OR (c.created_at,c.id)<(before_,after_id_)) ORDER BY c.created_at DESC,c.id DESC LIMIT 51) r;
  ELSIF section_='kyc' THEN
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC,r.id DESC) INTO items FROM (
      SELECT k.id,right(c.uin::text,8) AS "uinSuffix",a.code AS agent,k.status,k.version,to_char(k.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
        k.valid_until AS "validUntil",k.screening_clear AS "screeningClear",c.consent_at IS NOT NULL AS "hasConsent",
        c.phone_verified_at IS NOT NULL AS "phoneVerified",
        ARRAY(SELECT d.side FROM npay.kyc_documents d WHERE d.case_id=k.id AND d.quality_pass ORDER BY d.side) AS documents,
        ARRAY(SELECT i.kind FROM npay.identity_checks i WHERE i.case_id=k.id AND i.passed ORDER BY i.kind) AS checks
      FROM npay.kyc_cases k JOIN npay.customers c ON c.id=k.customer_id JOIN npay.agents a ON a.id=k.agent_id WHERE k.organization_id=org AND (before_ IS NULL OR (k.created_at,k.id)<(before_,after_id_)) ORDER BY k.created_at DESC,k.id DESC LIMIT 51) r;
  ELSE RAISE invalid_parameter_value; END IF;
  RETURN extra||jsonb_build_object('organization',(SELECT name FROM npay.organizations WHERE id=org),'items',coalesce(items,'[]'::jsonb));
END $$;

-- Explicitly enroll a fresh wallet for the real mobile identity. Never attach it to
-- a historical agent on the basis of a name or a matching role.
CREATE FUNCTION npay_private.dashboard_open_wallet(admin_ uuid, account_ uuid,branch_ uuid,limit_ bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); agent uuid; principal uuid;
BEGIN
  PERFORM npay_private.lock_org(org);
  IF NOT EXISTS(SELECT FROM npay.branches WHERE organization_id=org AND id=branch_) OR limit_ IS NULL THEN RAISE check_violation; END IF;
  SELECT agent_id INTO agent FROM npay_private.dashboard_agents WHERE organization_id=org AND account_id=account_;
  IF FOUND THEN
    IF NOT EXISTS(SELECT FROM npay.agents WHERE id=agent AND branch_id=branch_ AND limit_minor=limit_) THEN RAISE unique_violation; END IF;
    RETURN agent;
  END IF;
  INSERT INTO npay.agents(organization_id,branch_id,code,status,limit_minor) VALUES(org,branch_,'NP-'||account_::text,'ACTIVE',limit_) RETURNING id INTO agent;
  INSERT INTO npay.principals(organization_id,subject,role,agent_id) VALUES(org,'npay-mobile/'||account_::text,'agent',agent) RETURNING id INTO principal;
  INSERT INTO npay.ledger_accounts(organization_id,book,currency,code,agent_id) VALUES(org,'CAPACITY','AED','AGENT_AVAILABLE',agent),(org,'CAPACITY','AED','AGENT_RESERVED',agent);
  INSERT INTO npay_private.dashboard_agents(account_id,organization_id,agent_id,principal_id,enrolled_by) VALUES(account_,org,agent,principal,admin_);
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,subject_id,action) VALUES(org,admin_,agent,'WALLET_OPENED');
  RETURN agent;
END $$;


CREATE FUNCTION npay_private.dashboard_actor(org_ uuid,proof_ bytea,roles_ text[]) RETURNS uuid LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$
DECLARE p npay.principals;
BEGIN
  SELECT * INTO p FROM npay.principals WHERE id=coalesce(npay_private.session_principal(proof_),npay_private.local_operator_principal(proof_))
    AND active AND organization_id=org_ AND role=ANY(roles_) FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='A current authorized ledger operator session is required'; END IF;
  PERFORM set_config('npay.principal',p.id::text,true),set_config('npay.organization',org_::text,true),
    set_config('npay.agent','',true),set_config('npay.dashboard_proof',encode(proof_,'hex'),true);
  RETURN p.id;
END $$;

-- Keep legacy role checks. The account server has no EXECUTE grant on the
-- underlying posting commands; its two reviewed wrappers also require a fresh,
-- organization-bound ledger operator proof. A principal ID alone is insufficient.
CREATE OR REPLACE FUNCTION npay_private.authorize(o uuid,a uuid,roles text[]) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; proof bytea;
BEGIN
 IF session_user='npay_accounts' THEN
   proof:=decode(nullif(current_setting('npay.dashboard_proof',true),''),'hex');
 END IF;
 SELECT p.id INTO actor FROM npay.principals p WHERE p.id=npay_private.principal_id() AND p.active
 AND p.organization_id=o AND p.role=ANY(roles) AND npay_private.visible(o,a)
 AND CASE session_user WHEN 'npay_worker' THEN p.role='worker' WHEN 'npay_reconciler' THEN p.role='reconciler'
 WHEN 'npay_api' THEN p.role IN ('master','maker','checker','agent','compliance')
 WHEN 'npay_accounts' THEN p.role IN ('maker','checker') AND p.id=coalesce(npay_private.session_principal(proof),npay_private.local_operator_principal(proof))
 ELSE false END FOR SHARE;
 IF actor IS NULL THEN RAISE insufficient_privilege; END IF;
 RETURN actor;
END $$;

CREATE FUNCTION npay_private.dashboard_funding(admin_ uuid,proof_ bytea,action_ text,id_ uuid,version_ integer,
  account_ uuid,minor_ bigint,reason_ text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; link npay_private.dashboard_agents;
  r npay.topup_requests; intent npay.allocations; posted npay.post_result;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,CASE action_ WHEN 'prepare' THEN ARRAY['maker'] WHEN 'approve' THEN ARRAY['checker'] ELSE ARRAY['maker','checker'] END);
  PERFORM npay_private.lock_org(org);
  IF action_='prepare' AND account_ IS NOT NULL THEN
    SELECT * INTO STRICT link FROM npay_private.dashboard_agents WHERE account_id=account_ AND organization_id=org;
    INSERT INTO npay.topup_requests(id,organization_id,agent_id,amount_minor,actor_id,status)
      VALUES(id_,org,link.agent_id,minor_,link.principal_id,'REQUESTED') ON CONFLICT(id) DO NOTHING;
    IF NOT EXISTS(SELECT FROM npay.topup_requests WHERE id=id_ AND organization_id=org AND agent_id=link.agent_id AND actor_id=link.principal_id AND amount_minor=minor_) THEN RAISE unique_violation; END IF;
  END IF;
  SELECT * INTO STRICT r FROM npay.topup_requests WHERE organization_id=org AND id=id_ FOR UPDATE;
  SELECT * INTO intent FROM npay.allocations WHERE organization_id=org AND topup_id=id_;
  IF action_='prepare' AND intent.maker_id=actor THEN RETURN r.status; END IF;
  IF action_='approve' AND intent.checker_id=actor AND r.status IN ('APPROVED','POSTED') THEN RETURN r.status; END IF;
  IF action_='post' AND r.status='POSTED' THEN RETURN r.status; END IF;
  IF r.version IS DISTINCT FROM version_ THEN RAISE check_violation USING MESSAGE='Stale request'; END IF;
  CASE action_
    WHEN 'prepare' THEN PERFORM npay_private.request_allocation(id_,r.agent_id,'ALLOCATE',r.amount_minor,r.id);
    WHEN 'approve' THEN PERFORM npay_private.approve_allocation(intent.id,intent.version);
    WHEN 'post' THEN
      SELECT * INTO posted FROM npay_private.post_allocation(intent.id,'web-post/'||intent.id);
    WHEN 'reject' THEN
      IF r.status NOT IN ('REQUESTED','IN_REVIEW') OR nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE check_violation; END IF;
      IF intent.id IS NOT NULL THEN UPDATE npay.allocations SET status='REJECTED',version=version+1 WHERE id=intent.id AND status='REQUESTED'; END IF;
      UPDATE npay.topup_requests SET status='REJECTED',version=version+1 WHERE id=r.id;
    ELSE RAISE invalid_parameter_value;
  END CASE;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,r.id,action_,reason_);
  RETURN (SELECT status FROM npay.topup_requests WHERE id=r.id);
END $$;

CREATE FUNCTION npay_private.dashboard_kyc(admin_ uuid,proof_ bytea,id_ uuid,version_ integer,decision_ text,reason_ text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; k npay.kyc_cases;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  PERFORM npay_private.lock_org(org);
  SELECT * INTO STRICT k FROM npay.kyc_cases WHERE organization_id=org AND id=id_ FOR UPDATE;
  IF decision_ NOT IN ('APPROVED','REJECTED','CHANGES_REQUIRED') OR decision_ IS NULL OR
     nullif(btrim(reason_),'') IS NULL OR length(reason_)>240 THEN RAISE invalid_parameter_value; END IF;
  IF k.reviewer_id=actor AND k.status=decision_ AND k.version=version_+1 AND EXISTS(
    SELECT FROM npay_private.dashboard_events WHERE organization_id=org AND subject_id=id_ AND actor_id=actor AND action=decision_ AND reason=reason_) THEN RETURN decision_; END IF;
  IF k.version IS DISTINCT FROM version_ OR k.status NOT IN ('SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW')
    OR k.submitted_by=actor OR EXISTS(SELECT FROM npay.kyc_cases n WHERE n.customer_id=k.customer_id AND (n.created_at,n.id)>(k.created_at,k.id))
    THEN RAISE check_violation; END IF;
  IF decision_='APPROVED' AND (NOT k.screening_clear OR current_date NOT BETWEEN k.issued_on AND k.valid_until
    OR NOT EXISTS(SELECT FROM npay.customers WHERE id=k.customer_id AND consent_at IS NOT NULL AND phone_verified_at IS NOT NULL)
    OR NOT EXISTS(SELECT FROM npay.agents WHERE id=k.agent_id AND status='ACTIVE')
    OR (SELECT count(DISTINCT side) FROM npay.kyc_documents WHERE case_id=id_ AND quality_pass)<>2
    OR (SELECT count(DISTINCT kind) FROM npay.identity_checks WHERE case_id=id_ AND passed)<>3
    OR EXISTS(SELECT FROM npay.organizations WHERE id=org AND frozen)
    OR EXISTS(SELECT FROM npay.holds WHERE organization_id=org AND active AND agent_id=k.agent_id))
    THEN RAISE check_violation USING MESSAGE='Independent verification evidence incomplete'; END IF;
  INSERT INTO npay.kyc_decisions(organization_id,agent_id,actor_id,source,digest,case_id,case_version,decision)
    VALUES(org,k.agent_id,actor,'ADMIN_REVIEW',sha256(convert_to(concat_ws('|',k.id,k.version,actor,decision_,reason_),'UTF8')),k.id,k.version,decision_);
  UPDATE npay.kyc_cases SET reviewer_id=actor,status=decision_,version=version+1,
    verified_at=CASE WHEN decision_='APPROVED' THEN clock_timestamp() END WHERE id=k.id;
  INSERT INTO npay_private.dashboard_events(organization_id,admin_id,actor_id,subject_id,action,reason) VALUES(org,admin_,actor,k.id,decision_,reason_);
  RETURN decision_;
END $$;

REVOKE ALL ON FUNCTION npay_private.dashboard_org(uuid),npay_private.dashboard_read(uuid,text,timestamptz,uuid),
 npay_private.dashboard_open_wallet(uuid,uuid,uuid,bigint),npay_private.dashboard_actor(uuid,bytea,text[]),
 npay_private.dashboard_funding(uuid,bytea,text,uuid,integer,uuid,bigint,text),npay_private.dashboard_kyc(uuid,bytea,uuid,integer,text,text) FROM PUBLIC;


CREATE FUNCTION npay_private.dashboard_wallet_link(admin_ uuid,account_ uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT agent_id FROM npay_private.dashboard_agents WHERE organization_id=npay_private.dashboard_org(admin_) AND account_id=account_
$$;
REVOKE ALL ON FUNCTION npay_private.dashboard_wallet_link(uuid,uuid) FROM PUBLIC;

