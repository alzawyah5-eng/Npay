CREATE FUNCTION npay_private.principal_id() RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog,pg_temp AS $$ SELECT nullif(current_setting('npay.principal',true),'')::uuid $$;
CREATE FUNCTION npay_private.visible(o uuid,a uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM npay.principals p WHERE p.id=npay_private.principal_id() AND p.organization_id=o AND p.active
   AND (p.role<>'agent' OR p.agent_id=a) AND o=nullif(current_setting('npay.organization',true),'')::uuid)
$$;
CREATE FUNCTION npay_private.bind_actor(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE p npay.principals;
BEGIN
 SELECT * INTO STRICT p FROM npay.principals WHERE id=p_id AND active;
 IF NOT (CASE session_user WHEN 'npay_api' THEN p.role IN ('master','maker','checker','compliance','agent')
 WHEN 'npay_worker' THEN p.role='worker' WHEN 'npay_reconciler' THEN p.role='reconciler'
 WHEN 'npay_auditor' THEN p.role='auditor' ELSE false END) THEN RAISE insufficient_privilege; END IF;
 PERFORM set_config('npay.organization',p.organization_id::text,true),set_config('npay.principal',p.id::text,true),
   set_config('npay.agent',coalesce(p.agent_id::text,''),true);
END $$;
GRANT EXECUTE ON FUNCTION npay_private.bind_actor(uuid),npay_private.visible(uuid,uuid),npay_private.principal_id() TO npay_api,npay_worker,npay_reconciler,npay_auditor;
CREATE FUNCTION npay_private.authorize(o uuid,a uuid,roles text[]) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.id INTO actor FROM npay.principals p WHERE p.id=npay_private.principal_id() AND p.active
 AND p.organization_id=o AND p.role=ANY(roles) AND npay_private.visible(o,a)
 AND CASE session_user WHEN 'npay_worker' THEN p.role='worker' WHEN 'npay_reconciler' THEN p.role='reconciler'
 WHEN 'npay_api' THEN p.role IN ('master','maker','checker','agent','compliance') ELSE false END FOR SHARE;
 IF actor IS NULL THEN RAISE insufficient_privilege; END IF;
 RETURN actor;
END $$;
ALTER TABLE npay.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.branches FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.branches TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.branches TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.agents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.agents TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.agents TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,id)) WITH CHECK(npay_private.visible(organization_id,id));
ALTER TABLE npay.principals ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.principals FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.principals TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.principals TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.onboarding_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.onboarding_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.onboarding_evidence TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.onboarding_evidence TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.activation_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.activation_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.activation_invites TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.activation_invites TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.sessions TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.sessions TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.customers FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.customers TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.customers TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.kyc_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_cases TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_cases TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.kyc_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_documents TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_documents TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.identity_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.identity_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.identity_checks TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.identity_checks TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.beneficiaries FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.beneficiaries TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.beneficiaries TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.policies FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.policies TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.policies TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.quotes FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.quotes TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.quotes TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.consents FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.consents TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.consents TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.payment_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.payment_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.payment_evidence TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.payment_evidence TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.provider_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.provider_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.provider_accounts TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.provider_accounts TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.balance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.balance_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.balance_snapshots TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.balance_snapshots TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.funding_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.funding_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.funding_evidence TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.funding_evidence TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.topup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.topup_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.topup_requests TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.topup_requests TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.allocations TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.allocations TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.transfers TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.transfers TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.holds FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.holds TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.holds TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.provider_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.provider_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.provider_evidence TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.provider_evidence TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.adjustments FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.adjustments TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.adjustments TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.ledger_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.ledger_accounts TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.ledger_accounts TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.journals FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.journals TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.journals TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.entries FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.entries TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.entries TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.reservations FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.reservations TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.reservations TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.commission_accruals ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.commission_accruals FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.commission_accruals TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.commission_accruals TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.settlements FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.settlements TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.settlements TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.outbox TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.outbox TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
ALTER TABLE npay.command_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.command_results FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.command_results TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.command_results TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.audit_events TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.audit_events TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.reconciliation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.reconciliation_items FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.reconciliation_items TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.reconciliation_items TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(organization_id,NULL::uuid)) WITH CHECK(npay_private.visible(organization_id,NULL::uuid));
ALTER TABLE npay.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.organizations TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.organizations TO npay_api,npay_worker,npay_reconciler,npay_auditor
 USING(npay_private.visible(id,NULL::uuid)) WITH CHECK(npay_private.visible(id,NULL::uuid));
GRANT SELECT ON npay.currencies,npay.countries TO npay_api,npay_worker,npay_reconciler,npay_auditor;
GRANT SELECT ON npay.agents,npay.beneficiaries,npay.topup_requests,npay.allocations,npay.quotes,npay.transfers,npay.reservations,npay.ledger_accounts,npay.commission_accruals TO npay_api;
GRANT SELECT ON npay.outbox,npay.transfers,npay.reservations TO npay_worker;
GRANT SELECT ON npay.provider_accounts,npay.balance_snapshots,npay.provider_evidence,npay.journals,npay.entries,npay.ledger_accounts,npay.reconciliation_items TO npay_reconciler;
CREATE VIEW npay.masked_transfers WITH (security_barrier=true) AS
 SELECT id,organization_id,agent_id,status,created_at FROM npay.transfers WHERE npay_private.visible(organization_id,agent_id);
GRANT SELECT ON npay.masked_transfers TO npay_auditor;
CREATE INDEX transfer_history ON npay.transfers(organization_id,agent_id,created_at DESC,id DESC);
CREATE INDEX pending_kyc ON npay.kyc_cases(organization_id,created_at,id) WHERE status='COMPLIANCE_REVIEW';
CREATE INDEX pending_topup ON npay.topup_requests(organization_id,agent_id,status,created_at,id);
CREATE INDEX account_history ON npay.entries(account_id,created_at,id);
CREATE INDEX due_work ON npay.outbox(due_at,id) WHERE state<>'DONE';
CREATE INDEX open_breaks ON npay.reconciliation_items(organization_id,created_at,id) WHERE resolved_at IS NULL;
CREATE INDEX active_holds ON npay.holds(organization_id,agent_id,transfer_id) WHERE active;
CREATE INDEX latest_snapshot ON npay.balance_snapshots(organization_id,as_of DESC,id DESC);
CREATE FUNCTION npay_private.immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'Historical row is immutable' USING ERRCODE='55000'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.journals FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.entries FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.funding_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.balance_snapshots FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.provider_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.identity_checks FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_documents FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.payment_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.consents FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.quotes FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.policies FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.adjustments FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.audit_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.command_results FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
CREATE FUNCTION npay_private.balance_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j uuid;
BEGIN
 IF TG_TABLE_NAME='journals' THEN j:=NEW.id; ELSE j:=NEW.journal_id; END IF;
 IF (SELECT count(*) FROM npay.entries WHERE journal_id=j)<2 OR EXISTS(
  SELECT FROM npay.entries WHERE journal_id=j GROUP BY currency HAVING sum(signed_minor)<>0)
 THEN RAISE check_violation USING MESSAGE='Unbalanced journal'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT ON npay.journals DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION npay_private.balance_check();
CREATE CONSTRAINT TRIGGER entry_balanced AFTER INSERT ON npay.entries DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION npay_private.balance_check();
