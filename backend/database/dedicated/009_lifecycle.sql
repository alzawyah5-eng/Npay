-- Supplemental records for the lifecycle and accounting model in docs/04.

CREATE TABLE npay.agent_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  status text NOT NULL,
  agent_version integer NOT NULL CHECK(agent_version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(agent_id,agent_version)
);
ALTER TABLE npay.agent_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.agent_status_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.agent_status_events TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.agent_status_events TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.agent_status_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.customer_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  customer_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('PHONE','EMAIL')),
  ciphertext bytea NOT NULL,
  key_version integer NOT NULL CHECK(key_version>0),
  verified_at timestamptz,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.customer_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.customer_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.customer_contacts TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.customer_contacts TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.customer_contacts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.kyc_field_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  case_id uuid NOT NULL,
  field_name text NOT NULL,
  ciphertext bytea NOT NULL,
  key_version integer NOT NULL CHECK(key_version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.kyc_field_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_field_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_field_evidence TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_field_evidence TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_field_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.kyc_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  case_id uuid NOT NULL,
  case_version integer NOT NULL,
  decision text NOT NULL CHECK(decision IN ('APPROVED','REJECTED','RESTRICTED','CHANGES_REQUIRED')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(case_id,case_version)
);
ALTER TABLE npay.kyc_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.kyc_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.kyc_decisions TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.kyc_decisions TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.kyc_decisions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.risk_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  case_id uuid NOT NULL,
  policy_version integer NOT NULL,
  risk_class text NOT NULL CHECK(risk_class IN ('LOW','MEDIUM','HIGH')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.risk_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.risk_assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.risk_assessments TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.risk_assessments TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.risk_assessments FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.compliance_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  customer_id uuid NOT NULL,
  status text NOT NULL CHECK(status IN ('OPEN','HELD','RESOLVED')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.compliance_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.compliance_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.compliance_cases TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.compliance_cases TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));

CREATE TABLE npay.compliance_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  case_id uuid NOT NULL,
  decision text NOT NULL CHECK(decision IN ('HOLD','CLEAR','REJECT')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.compliance_cases(organization_id,agent_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.compliance_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.compliance_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.compliance_decisions TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.compliance_decisions TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.compliance_decisions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.beneficiary_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  beneficiary_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0),
  encrypted_wallet bytea NOT NULL,
  key_version integer NOT NULL,
  route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,beneficiary_id) REFERENCES npay.beneficiaries(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,agent_id,beneficiary_id,revision)
);
ALTER TABLE npay.beneficiary_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.beneficiary_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.beneficiary_versions TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.beneficiary_versions TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.beneficiary_versions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.provider_capabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  provider_id uuid NOT NULL,
  route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')),
  approved_at timestamptz NOT NULL,
  revision integer NOT NULL CHECK(revision>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(provider_id,route,revision)
);
ALTER TABLE npay.provider_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.provider_capabilities FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.provider_capabilities TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.provider_capabilities TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.provider_capabilities FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.provider_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  provider_id uuid NOT NULL,
  statement_ref text NOT NULL,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  amount_minor npay.positive_minor NOT NULL,
  booked_at timestamptz NOT NULL,
  direction text NOT NULL CHECK(direction IN ('CREDIT','DEBIT')),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(provider_id,statement_ref)
);
ALTER TABLE npay.provider_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.provider_statements FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.provider_statements TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.provider_statements TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.provider_statements FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.approval_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  allocation_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('REQUESTED','APPROVED','REJECTED','CANCELLED')),
  intent_version integer NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,allocation_id) REFERENCES npay.allocations(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(allocation_id,intent_version)
);
ALTER TABLE npay.approval_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.approval_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.approval_actions TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.approval_actions TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.approval_actions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  evidence_id uuid NOT NULL,
  event_ref text NOT NULL,
  status text NOT NULL CHECK(status IN ('OBSERVED','VERIFIED','REJECTED','REVERSED')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,evidence_id) REFERENCES npay.payment_evidence(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,event_ref)
);
ALTER TABLE npay.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.payment_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.payment_events TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.payment_events TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.payment_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.transfer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  transfer_id uuid NOT NULL,
  transfer_version integer NOT NULL,
  state text NOT NULL,
  correlation_id uuid NOT NULL,
  provider_evidence_id uuid,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(transfer_id,transfer_version),
  FOREIGN KEY(organization_id,agent_id,transfer_id,provider_evidence_id) REFERENCES npay.provider_evidence(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.transfer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.transfer_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.transfer_events TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.transfer_events TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.transfer_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.provider_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  transfer_id uuid NOT NULL,
  attempt integer NOT NULL CHECK(attempt>0),
  operation text NOT NULL CHECK(operation IN ('SUBMIT','QUERY')),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(transfer_id,attempt)
);
ALTER TABLE npay.provider_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.provider_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.provider_attempts TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.provider_attempts TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.provider_attempts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  transfer_id uuid NOT NULL UNIQUE,
  evidence_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  amount_minor npay.positive_minor NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.receipts TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.receipts TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.receipts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();
GRANT SELECT ON npay.receipts TO npay_api;

CREATE TABLE npay.settlement_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  reference text NOT NULL,
  checker_id uuid NOT NULL,
  settled_at timestamptz NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(actor_id<>checker_id),
  UNIQUE(organization_id,reference)
);
ALTER TABLE npay.settlement_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.settlement_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.settlement_batches TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.settlement_batches TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.settlement_batches FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.reconciliation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  provider_id uuid NOT NULL,
  cutoff timestamptz NOT NULL,
  completed_at timestamptz,
  status text NOT NULL CHECK(status IN ('OPEN','MATCHED','BREAKS')),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.reconciliation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.reconciliation_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.reconciliation_runs TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.reconciliation_runs TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));

CREATE TABLE npay.access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  document_id uuid NOT NULL,
  purpose text NOT NULL,
  correlation_id uuid NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,document_id) REFERENCES npay.kyc_documents(organization_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay.access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.access_events FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.access_events TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.access_events TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.access_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.settlement_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  quote_id uuid NOT NULL UNIQUE,
  provider_id uuid NOT NULL,
  checker_id uuid NOT NULL,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  expected_debit_minor npay.positive_minor NOT NULL,
  approved_at timestamptz NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,quote_id) REFERENCES npay.quotes(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(actor_id<>checker_id)
);
ALTER TABLE npay.settlement_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.settlement_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.settlement_mappings TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.settlement_mappings TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.settlement_mappings FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

CREATE TABLE npay.snapshot_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  source text NOT NULL CHECK(length(source) BETWEEN 1 AND 128),
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  snapshot_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  reflected_minor npay.positive_minor NOT NULL,
  provider_hold_ref text NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,snapshot_id) REFERENCES npay.balance_snapshots(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,reservation_id) REFERENCES npay.reservations(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(snapshot_id,reservation_id),
  UNIQUE(snapshot_id,provider_hold_ref)
);
ALTER TABLE npay.snapshot_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.snapshot_reservations FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.snapshot_reservations TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.snapshot_reservations TO npay_api,npay_worker,npay_reconciler,npay_auditor USING(npay_private.visible(organization_id,NULL)) WITH CHECK(npay_private.visible(organization_id,NULL));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay.snapshot_reservations FOR EACH ROW EXECUTE FUNCTION npay_private.immutable();

-- Preserve the actual stored revision when upgrading a populated dedicated schema.
INSERT INTO npay.beneficiary_versions(organization_id,agent_id,beneficiary_id,revision,encrypted_wallet,key_version,route,actor_id,source,digest)
SELECT b.organization_id,b.agent_id,b.id,b.version,b.encrypted_wallet,b.key_version,b.route,c.actor_id,'MIGRATION_EXISTING_PROFILE',sha256(b.encrypted_wallet)
FROM npay.beneficiaries b JOIN npay.customers c ON c.id=b.customer_id;
ALTER TABLE npay.quotes ADD FOREIGN KEY(organization_id,agent_id,beneficiary_id,beneficiary_version) REFERENCES npay.beneficiary_versions(organization_id,agent_id,beneficiary_id,revision) ON DELETE RESTRICT;
ALTER TABLE npay.settlements ADD COLUMN batch_id uuid, ADD FOREIGN KEY(organization_id,batch_id) REFERENCES npay.settlement_batches(organization_id,id) ON DELETE RESTRICT;
ALTER TABLE npay.reconciliation_items ADD COLUMN run_id uuid, ADD FOREIGN KEY(organization_id,run_id) REFERENCES npay.reconciliation_runs(organization_id,id) ON DELETE RESTRICT;
ALTER TABLE npay.sessions ADD COLUMN issuer text NOT NULL DEFAULT 'LOCAL_MOCK';
ALTER TABLE npay.principals ADD COLUMN issuer text NOT NULL DEFAULT 'LOCAL_MOCK', ADD UNIQUE(issuer,subject);
ALTER TABLE npay.kyc_cases DROP CONSTRAINT kyc_cases_status_check, ADD CHECK(status IN ('DRAFT','SUBMITTED','VERIFICATION_PENDING','COMPLIANCE_REVIEW','APPROVED','RESTRICTED','REJECTED','CHANGES_REQUIRED','EXPIRED'));
ALTER TABLE npay.allocations DROP CONSTRAINT allocations_status_check, ADD CHECK(status IN ('REQUESTED','APPROVED','POSTED','REJECTED','CANCELLED'));
ALTER TABLE npay.topup_requests DROP CONSTRAINT topup_requests_status_check, ADD CHECK(status IN ('REQUESTED','IN_REVIEW','APPROVED','POSTED','REJECTED','CANCELLED','POST_FAILED'));
ALTER TABLE npay.transfers DROP CONSTRAINT transfers_status_check, ADD CHECK(status IN ('DRAFT','QUOTED','CUSTOMER_CONFIRMED','PAYMENT_VERIFIED','RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN','COMPLETED','DEFINITELY_FAILED','EXPIRED','CANCELLED','RETURN_PENDING','RETURNED','REFUND_PENDING','REFUNDED'));
ALTER TABLE npay.journals ADD COLUMN evidence_id uuid, ADD FOREIGN KEY(organization_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,id) ON DELETE RESTRICT;
ALTER TABLE npay.command_results ADD COLUMN payload_digest bytea GENERATED ALWAYS AS (sha256(uuid_send(subject_id) || int4send(CASE command WHEN 'issue' THEN 1 WHEN 'allocation' THEN 2 WHEN 'reserve' THEN 3 WHEN 'adjustment' THEN 4 ELSE 5 END))) STORED;
