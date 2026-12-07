CREATE SCHEMA npay AUTHORIZATION npay_owner;
CREATE SCHEMA npay_meta AUTHORIZATION npay_owner;
CREATE SCHEMA npay_private AUTHORIZATION npay_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE npay_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT USAGE ON SCHEMA npay_meta,npay,npay_private TO npay_api,npay_worker,npay_reconciler,npay_auditor;
CREATE TABLE npay_meta.schema_migrations (
 sequence integer PRIMARY KEY, name text UNIQUE NOT NULL, checksum text NOT NULL CHECK(length(checksum)=64),
 applied_at timestamptz NOT NULL DEFAULT clock_timestamp(), runner_version text NOT NULL, duration_ms integer NOT NULL
);
GRANT SELECT ON npay_meta.schema_migrations TO npay_api,npay_worker,npay_reconciler,npay_auditor;
GRANT USAGE ON SCHEMA npay,npay_meta,npay_private TO npay_migrator;
GRANT SELECT ON npay_meta.schema_migrations TO npay_migrator;
CREATE DOMAIN npay.positive_minor AS bigint CHECK (VALUE BETWEEN 1 AND 999999999999);
CREATE TABLE npay.currencies(code text PRIMARY KEY CHECK(code ~ '^[A-Z]{3}$'), scale smallint NOT NULL CHECK(scale BETWEEN 0 AND 4));
CREATE TABLE npay.countries(code text PRIMARY KEY CHECK(code ~ '^[A-Z]{2}$'));
INSERT INTO npay.currencies VALUES ('AED',2),('BDT',2),('PHP',2);
INSERT INTO npay.countries VALUES ('AE'),('BD'),('PH');
CREATE TABLE npay.organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, frozen boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE npay.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  country text NOT NULL REFERENCES npay.countries(code) ON DELETE RESTRICT,
  UNIQUE(organization_id,id)
);

CREATE TABLE npay.agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL,
  code text NOT NULL,
  status text NOT NULL CHECK(status IN ('DRAFT','ONBOARDING_REVIEW','INVITED','ACTIVATION_PENDING','ACTIVE','REJECTED','SUSPENDED','CLOSED')),
  limit_minor npay.positive_minor NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,branch_id) REFERENCES npay.branches(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,code)
);

CREATE TABLE npay.principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  subject text NOT NULL,
  role text NOT NULL CHECK(role IN ('master','maker','checker','compliance','agent','worker','reconciler','auditor')),
  agent_id uuid,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  CHECK((role='agent')=(agent_id IS NOT NULL)),
  UNIQUE(organization_id,subject)
);

CREATE TABLE npay.onboarding_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  encrypted_record bytea NOT NULL,
  key_version integer NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.activation_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  token_digest bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  email_digest bytea NOT NULL,
  phone_digest bytea NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  principal_id uuid NOT NULL,
  token_digest bytea NOT NULL UNIQUE,
  mfa_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,principal_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  uin uuid NOT NULL,
  actor_id uuid NOT NULL,
  encrypted_profile bytea NOT NULL,
  key_version integer NOT NULL,
  dedup_version integer NOT NULL,
  identifier_hmac bytea NOT NULL CHECK(octet_length(identifier_hmac)=32),
  phone_verified_at timestamptz,
  consent_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,uin),
  UNIQUE(organization_id,dedup_version,identifier_hmac)
);

CREATE TABLE npay.kyc_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  dob date NOT NULL,
  issued_on date NOT NULL,
  valid_until date NOT NULL,
  status text NOT NULL CHECK(status IN ('DRAFT','COMPLIANCE_REVIEW','APPROVED','RESTRICTED','REJECTED','CHANGES_REQUIRED','EXPIRED')),
  reviewer_id uuid,
  submitted_by uuid NOT NULL,
  verified_at timestamptz,
  screening_clear boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,reviewer_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,submitted_by) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(dob<issued_on AND issued_on<valid_until),
  CHECK(reviewer_id IS DISTINCT FROM submitted_by),
  UNIQUE(organization_id,agent_id,customer_id,id)
);

CREATE TABLE npay.kyc_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  case_id uuid NOT NULL,
  side text NOT NULL CHECK(side IN ('front','back')),
  ciphertext bytea NOT NULL,
  quality_pass boolean NOT NULL,
  key_version integer NOT NULL,
  legal_hold boolean NOT NULL DEFAULT false,
  retain_until date,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(case_id,side)
);

CREATE TABLE npay.identity_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  case_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('GOVERNMENT','AML','OCR_REVIEW')),
  passed boolean NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(case_id,kind)
);

CREATE TABLE npay.beneficiaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  encrypted_wallet bytea NOT NULL,
  key_version integer NOT NULL,
  route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,agent_id,customer_id,id)
);

CREATE TABLE npay.policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')),
  maker_id uuid NOT NULL,
  checker_id uuid NOT NULL,
  rate numeric(24,10) NOT NULL CHECK(rate>0),
  fee_minor bigint NOT NULL CHECK(fee_minor BETWEEN 0 AND 999999999999),
  commission_factor numeric(8,7) NOT NULL CHECK(commission_factor BETWEEN 0 AND 1),
  limit_minor npay.positive_minor NOT NULL,
  approved_at timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,maker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(maker_id<>checker_id),
  UNIQUE(organization_id,route,version)
);

CREATE TABLE npay.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  case_id uuid NOT NULL,
  beneficiary_id uuid NOT NULL,
  beneficiary_version integer NOT NULL,
  policy_id uuid NOT NULL,
  send_minor npay.positive_minor NOT NULL,
  fee_minor bigint NOT NULL CHECK(fee_minor>=0),
  total_minor npay.positive_minor NOT NULL,
  receive_minor npay.positive_minor NOT NULL,
  target_currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id) REFERENCES npay.customers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id,case_id) REFERENCES npay.kyc_cases(organization_id,agent_id,customer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,customer_id,beneficiary_id) REFERENCES npay.beneficiaries(organization_id,agent_id,customer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,policy_id) REFERENCES npay.policies(organization_id,id) ON DELETE RESTRICT,
  CHECK(send_minor+fee_minor=total_minor)
);

CREATE TABLE npay.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  quote_id uuid NOT NULL UNIQUE,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,quote_id) REFERENCES npay.quotes(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.payment_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  quote_id uuid NOT NULL UNIQUE,
  amount_minor npay.positive_minor NOT NULL,
  verified boolean NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,quote_id) REFERENCES npay.quotes(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,source,digest)
);

CREATE TABLE npay.provider_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  account_ref text NOT NULL,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id),
  CHECK(currency='AED')
);

CREATE TABLE npay.balance_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  provider_id uuid NOT NULL,
  available_minor bigint NOT NULL CHECK(available_minor>=0),
  as_of timestamptz NOT NULL,
  settled_watermark bigint NOT NULL CHECK(settled_watermark>=0),
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,source,digest)
);

CREATE TABLE npay.funding_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  amount_minor npay.positive_minor NOT NULL,
  checker_id uuid NOT NULL,
  verified_at timestamptz NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(actor_id<>checker_id),
  UNIQUE(organization_id,source,digest)
);

CREATE TABLE npay.topup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  amount_minor npay.positive_minor NOT NULL,
  actor_id uuid NOT NULL,
  status text NOT NULL CHECK(status IN ('REQUESTED','IN_REVIEW','APPROVED','POSTED','REJECTED','CANCELLED')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  topup_id uuid UNIQUE,
  amount_minor npay.positive_minor NOT NULL,
  kind text NOT NULL CHECK(kind IN ('ALLOCATE','RECOVER')),
  status text NOT NULL CHECK(status IN ('REQUESTED','APPROVED','POSTED','REJECTED')),
  maker_id uuid NOT NULL,
  checker_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,topup_id) REFERENCES npay.topup_requests(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,maker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(maker_id IS DISTINCT FROM checker_id)
);

CREATE TABLE npay.transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  quote_id uuid NOT NULL UNIQUE,
  created_by uuid NOT NULL,
  provider_ref uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status text NOT NULL CHECK(status IN ('PAYMENT_VERIFIED','RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN','COMPLETED','DEFINITELY_FAILED','RETURNED','REFUNDED')),
  refunded_minor bigint NOT NULL DEFAULT 0 CHECK(refunded_minor>=0),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,quote_id) REFERENCES npay.quotes(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,created_by) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid,
  active boolean NOT NULL,
  reason text NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.provider_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  event_ref text NOT NULL,
  outcome text NOT NULL CHECK(outcome IN ('ACCEPTED','UNKNOWN','PAID','NO_DEBIT','RETURN_CLEARED','REFUND_CLEARED')),
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK(amount_minor>=0),
  verified boolean NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(provider_id,event_ref),
  UNIQUE(organization_id,agent_id,transfer_id,id)
);

CREATE TABLE npay.adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  evidence_id uuid NOT NULL UNIQUE,
  amount_minor npay.positive_minor NOT NULL,
  kind text NOT NULL CHECK(kind IN ('RETURN','REFUND')),
  maker_id uuid NOT NULL,
  checker_id uuid NOT NULL,
  include_fee boolean NOT NULL DEFAULT false,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,maker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(maker_id<>checker_id)
);

CREATE TABLE npay.ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  book text NOT NULL CHECK(book IN ('CAPACITY','SETTLEMENT')),
  code text NOT NULL,
  agent_id uuid,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  balance_minor bigint NOT NULL DEFAULT 0 CHECK(balance_minor>=0),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  UNIQUE NULLS NOT DISTINCT(organization_id,book,code,agent_id,currency),
  UNIQUE(organization_id,id,book,currency),
  CHECK(book <> 'CAPACITY' OR (currency='AED' AND code IN ('TREASURY_AVAILABLE','AGENT_AVAILABLE','AGENT_RESERVED','CAPACITY_CONSUMED','CAPACITY_SOURCE') AND (agent_id IS NOT NULL)=(code IN ('AGENT_AVAILABLE','AGENT_RESERVED'))))
);

CREATE TABLE npay.journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  book text NOT NULL,
  event_ref text NOT NULL,
  actor_id uuid NOT NULL,
  backing_snapshot_id uuid,
  reverses_id uuid,
  subject_id uuid NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,backing_snapshot_id) REFERENCES npay.balance_snapshots(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,reverses_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,event_ref),
  UNIQUE(organization_id,id,book)
);

CREATE TABLE npay.entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  journal_id uuid NOT NULL,
  account_id uuid NOT NULL,
  book text NOT NULL,
  currency text NOT NULL,
  signed_minor bigint NOT NULL CHECK(signed_minor<>0),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,journal_id,book) REFERENCES npay.journals(organization_id,id,book) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,account_id,book,currency) REFERENCES npay.ledger_accounts(organization_id,id,book,currency) ON DELETE RESTRICT
);

CREATE TABLE npay.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL UNIQUE,
  journal_id uuid NOT NULL UNIQUE,
  final_journal_id uuid UNIQUE,
  amount_minor npay.positive_minor NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,final_journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.commission_accruals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL UNIQUE,
  policy_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor>=0),
  reversed_minor bigint NOT NULL DEFAULT 0 CHECK(reversed_minor BETWEEN 0 AND amount_minor),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,policy_id) REFERENCES npay.policies(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  accrual_id uuid NOT NULL UNIQUE,
  amount_minor npay.positive_minor NOT NULL,
  maker_id uuid NOT NULL,
  checker_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,accrual_id) REFERENCES npay.commission_accruals(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,maker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  CHECK(maker_id<>checker_id)
);

CREATE TABLE npay.outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL UNIQUE,
  state text NOT NULL CHECK(state IN ('SUBMIT','QUERY','DONE')),
  due_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,agent_id,id),
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay.transfers(organization_id,agent_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.command_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL,
  key text NOT NULL CHECK(length(key) BETWEEN 8 AND 128),
  command text NOT NULL,
  subject_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  balance_minor bigint NOT NULL,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
  UNIQUE(organization_id,actor_id,key)
);

CREATE TABLE npay.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL,
  action text NOT NULL,
  subject_id uuid NOT NULL,
  journal_id uuid,
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay.reconciliation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  transfer_id uuid,
  provider_id uuid NOT NULL,
  reason text NOT NULL,
  resolved_at timestamptz,
  actor_id uuid NOT NULL,
  source text NOT NULL,
  digest bytea NOT NULL CHECK(octet_length(digest)=32),
  UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,transfer_id) REFERENCES npay.transfers(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,provider_id) REFERENCES npay.provider_accounts(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

CREATE TABLE npay_private.integration_payloads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, evidence_id uuid NOT NULL,
 ciphertext bytea NOT NULL, key_version integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,id) ON DELETE RESTRICT);
