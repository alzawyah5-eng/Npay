# Npay PostgreSQL data dictionary

Generated from the verified PostgreSQL 17 catalog. UTC event instants use timestamptz. FK definitions include their delete action. ACL letters follow PostgreSQL GRANT notation.

## Entity relationships

The diagram groups duplicate foreign keys between the same two relations. The tables below specify every component of each key.

```mermaid
erDiagram
  kyc_documents ||--o{ access_events : references
  organizations ||--o{ access_events : references
  principals ||--o{ access_events : references
  agents ||--o{ activation_invites : references
  organizations ||--o{ activation_invites : references
  principals ||--o{ activation_invites : references
  agents ||--o{ adjustments : references
  organizations ||--o{ adjustments : references
  principals ||--o{ adjustments : references
  provider_evidence ||--o{ adjustments : references
  transfers ||--o{ adjustments : references
  agents ||--o{ agent_status_events : references
  organizations ||--o{ agent_status_events : references
  principals ||--o{ agent_status_events : references
  branches ||--o{ agents : references
  organizations ||--o{ agents : references
  allocations ||--o{ allocation_notifications : references
  journals ||--o{ allocation_notifications : references
  principals ||--o{ allocation_notifications : references
  agents ||--o{ allocations : references
  organizations ||--o{ allocations : references
  principals ||--o{ allocations : references
  topup_requests ||--o{ allocations : references
  agents ||--o{ approval_actions : references
  allocations ||--o{ approval_actions : references
  organizations ||--o{ approval_actions : references
  principals ||--o{ approval_actions : references
  journals ||--o{ audit_events : references
  organizations ||--o{ audit_events : references
  principals ||--o{ audit_events : references
  organizations ||--o{ balance_snapshots : references
  principals ||--o{ balance_snapshots : references
  provider_accounts ||--o{ balance_snapshots : references
  agents ||--o{ beneficiaries : references
  customers ||--o{ beneficiaries : references
  organizations ||--o{ beneficiaries : references
  agents ||--o{ beneficiary_versions : references
  beneficiaries ||--o{ beneficiary_versions : references
  organizations ||--o{ beneficiary_versions : references
  principals ||--o{ beneficiary_versions : references
  countries ||--o{ branches : references
  organizations ||--o{ branches : references
  journals ||--o{ command_results : references
  organizations ||--o{ command_results : references
  principals ||--o{ command_results : references
  agents ||--o{ commission_accruals : references
  organizations ||--o{ commission_accruals : references
  policies ||--o{ commission_accruals : references
  transfers ||--o{ commission_accruals : references
  agents ||--o{ compliance_cases : references
  customers ||--o{ compliance_cases : references
  organizations ||--o{ compliance_cases : references
  principals ||--o{ compliance_cases : references
  agents ||--o{ compliance_decisions : references
  compliance_cases ||--o{ compliance_decisions : references
  organizations ||--o{ compliance_decisions : references
  principals ||--o{ compliance_decisions : references
  agents ||--o{ consents : references
  organizations ||--o{ consents : references
  principals ||--o{ consents : references
  quotes ||--o{ consents : references
  agents ||--o{ customer_contacts : references
  customers ||--o{ customer_contacts : references
  organizations ||--o{ customer_contacts : references
  principals ||--o{ customer_contacts : references
  agents ||--o{ customers : references
  organizations ||--o{ customers : references
  principals ||--o{ customers : references
  journals ||--o{ entries : references
  ledger_accounts ||--o{ entries : references
  organizations ||--o{ entries : references
  organizations ||--o{ funding_evidence : references
  principals ||--o{ funding_evidence : references
  agents ||--o{ holds : references
  organizations ||--o{ holds : references
  principals ||--o{ holds : references
  transfers ||--o{ holds : references
  agents ||--o{ identity_checks : references
  kyc_cases ||--o{ identity_checks : references
  organizations ||--o{ identity_checks : references
  principals ||--o{ identity_checks : references
  provider_evidence ||--o{ integration_payloads : references
  balance_snapshots ||--o{ journals : references
  journals ||--o{ journals : references
  organizations ||--o{ journals : references
  principals ||--o{ journals : references
  provider_evidence ||--o{ journals : references
  agents ||--o{ kyc_cases : references
  customers ||--o{ kyc_cases : references
  organizations ||--o{ kyc_cases : references
  principals ||--o{ kyc_cases : references
  agents ||--o{ kyc_decisions : references
  kyc_cases ||--o{ kyc_decisions : references
  organizations ||--o{ kyc_decisions : references
  principals ||--o{ kyc_decisions : references
  agents ||--o{ kyc_documents : references
  kyc_cases ||--o{ kyc_documents : references
  organizations ||--o{ kyc_documents : references
  principals ||--o{ kyc_documents : references
  agents ||--o{ kyc_field_evidence : references
  kyc_cases ||--o{ kyc_field_evidence : references
  organizations ||--o{ kyc_field_evidence : references
  principals ||--o{ kyc_field_evidence : references
  agents ||--o{ ledger_accounts : references
  currencies ||--o{ ledger_accounts : references
  organizations ||--o{ ledger_accounts : references
  agents ||--o{ local_operator_keys : references
  principals ||--o{ local_operator_keys : references
  local_operator_keys ||--o{ local_operator_sessions : references
  provider_evidence ||--o{ observation_inbox : references
  agents ||--o{ onboarding_evidence : references
  organizations ||--o{ onboarding_evidence : references
  principals ||--o{ onboarding_evidence : references
  agents ||--o{ outbox : references
  organizations ||--o{ outbox : references
  transfers ||--o{ outbox : references
  agents ||--o{ payment_events : references
  organizations ||--o{ payment_events : references
  payment_evidence ||--o{ payment_events : references
  principals ||--o{ payment_events : references
  agents ||--o{ payment_evidence : references
  organizations ||--o{ payment_evidence : references
  principals ||--o{ payment_evidence : references
  quotes ||--o{ payment_evidence : references
  organizations ||--o{ policies : references
  principals ||--o{ policies : references
  agents ||--o{ principals : references
  organizations ||--o{ principals : references
  currencies ||--o{ provider_accounts : references
  organizations ||--o{ provider_accounts : references
  agents ||--o{ provider_attempts : references
  balance_snapshots ||--o{ provider_attempts : references
  organizations ||--o{ provider_attempts : references
  principals ||--o{ provider_attempts : references
  transfers ||--o{ provider_attempts : references
  organizations ||--o{ provider_capabilities : references
  principals ||--o{ provider_capabilities : references
  provider_accounts ||--o{ provider_capabilities : references
  agents ||--o{ provider_evidence : references
  currencies ||--o{ provider_evidence : references
  organizations ||--o{ provider_evidence : references
  principals ||--o{ provider_evidence : references
  provider_accounts ||--o{ provider_evidence : references
  transfers ||--o{ provider_evidence : references
  currencies ||--o{ provider_statements : references
  organizations ||--o{ provider_statements : references
  principals ||--o{ provider_statements : references
  provider_accounts ||--o{ provider_statements : references
  agents ||--o{ quotes : references
  beneficiaries ||--o{ quotes : references
  beneficiary_versions ||--o{ quotes : references
  currencies ||--o{ quotes : references
  customers ||--o{ quotes : references
  kyc_cases ||--o{ quotes : references
  organizations ||--o{ quotes : references
  policies ||--o{ quotes : references
  agents ||--o{ receipts : references
  currencies ||--o{ receipts : references
  journals ||--o{ receipts : references
  organizations ||--o{ receipts : references
  principals ||--o{ receipts : references
  provider_evidence ||--o{ receipts : references
  transfers ||--o{ receipts : references
  organizations ||--o{ reconciliation_items : references
  principals ||--o{ reconciliation_items : references
  provider_accounts ||--o{ reconciliation_items : references
  reconciliation_runs ||--o{ reconciliation_items : references
  transfers ||--o{ reconciliation_items : references
  organizations ||--o{ reconciliation_runs : references
  principals ||--o{ reconciliation_runs : references
  provider_accounts ||--o{ reconciliation_runs : references
  agents ||--o{ reservations : references
  journals ||--o{ reservations : references
  organizations ||--o{ reservations : references
  transfers ||--o{ reservations : references
  agents ||--o{ risk_assessments : references
  kyc_cases ||--o{ risk_assessments : references
  organizations ||--o{ risk_assessments : references
  principals ||--o{ risk_assessments : references
  principals ||--o{ sandbox_actions : references
  sandbox_transfers ||--o{ sandbox_actions : references
  principals ||--o{ sandbox_approvals : references
  sandbox_instructions ||--o{ sandbox_approvals : references
  principals ||--o{ sandbox_attempts : references
  sandbox_transfers ||--o{ sandbox_attempts : references
  currencies ||--o{ sandbox_backing_checks : references
  principals ||--o{ sandbox_backing_checks : references
  sandbox_attempts ||--o{ sandbox_backing_checks : references
  beneficiary_versions ||--o{ sandbox_instructions : references
  currencies ||--o{ sandbox_instructions : references
  principals ||--o{ sandbox_instructions : references
  quotes ||--o{ sandbox_instructions : references
  sandbox_merchants ||--o{ sandbox_instructions : references
  organizations ||--o{ sandbox_merchants : references
  principals ||--o{ sandbox_observations : references
  sandbox_attempts ||--o{ sandbox_observations : references
  principals ||--o{ sandbox_transfers : references
  sandbox_attempts ||--o{ sandbox_transfers : references
  sandbox_instructions ||--o{ sandbox_transfers : references
  organizations ||--o{ sessions : references
  principals ||--o{ sessions : references
  organizations ||--o{ settlement_batches : references
  principals ||--o{ settlement_batches : references
  currencies ||--o{ settlement_mappings : references
  organizations ||--o{ settlement_mappings : references
  principals ||--o{ settlement_mappings : references
  provider_accounts ||--o{ settlement_mappings : references
  quotes ||--o{ settlement_mappings : references
  funding_evidence ||--o{ settlement_postings : references
  journals ||--o{ settlement_postings : references
  principals ||--o{ settlement_postings : references
  provider_evidence ||--o{ settlement_postings : references
  provider_statements ||--o{ settlement_postings : references
  agents ||--o{ settlements : references
  commission_accruals ||--o{ settlements : references
  organizations ||--o{ settlements : references
  principals ||--o{ settlements : references
  settlement_batches ||--o{ settlements : references
  balance_snapshots ||--o{ snapshot_reservations : references
  organizations ||--o{ snapshot_reservations : references
  principals ||--o{ snapshot_reservations : references
  reservations ||--o{ snapshot_reservations : references
  agents ||--o{ topup_requests : references
  organizations ||--o{ topup_requests : references
  principals ||--o{ topup_requests : references
  agents ||--o{ transfer_events : references
  organizations ||--o{ transfer_events : references
  principals ||--o{ transfer_events : references
  provider_evidence ||--o{ transfer_events : references
  transfers ||--o{ transfer_events : references
  agents ||--o{ transfers : references
  organizations ||--o{ transfers : references
  principals ||--o{ transfers : references
  quotes ||--o{ transfers : references
  principals ||--o{ transition_results : references
  provider_evidence ||--o{ transition_results : references
```

## npay.access_events

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| document_id | uuid | true |  |
| purpose | text | true |  |
| correlation_id | uuid | true |  |

```sql
access_events_digest_check CHECK ((octet_length(digest) = 32))
access_events_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
access_events_organization_id_document_id_fkey FOREIGN KEY (organization_id, document_id) REFERENCES npay.kyc_documents(organization_id, id) ON DELETE RESTRICT
access_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
access_events_organization_id_id_key UNIQUE (organization_id, id)
access_events_pkey PRIMARY KEY (id)
access_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_52fb1f22911fbb0f758587419a33739e ON npay.access_events USING btree (organization_id, document_id)
CREATE INDEX fk_c901bbea8392718bbfd35d96088d4c97 ON npay.access_events USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX access_events_organization_id_id_key ON npay.access_events USING btree (organization_id, id)
CREATE UNIQUE INDEX access_events_pkey ON npay.access_events USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.access_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.activation_invites

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| actor_id | uuid | true |  |
| token_digest | bytea | true |  |
| expires_at | timestamp with time zone | true |  |
| used_at | timestamp with time zone | false |  |
| email_digest | bytea | true |  |
| phone_digest | bytea | true |  |

```sql
activation_invites_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
activation_invites_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
activation_invites_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
activation_invites_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
activation_invites_organization_id_id_key UNIQUE (organization_id, id)
activation_invites_pkey PRIMARY KEY (id)
activation_invites_token_digest_key UNIQUE (token_digest)
CREATE INDEX fk_6b23b5b7b0deaf4166379c71b8bd8611 ON npay.activation_invites USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX activation_invites_organization_id_agent_id_id_key ON npay.activation_invites USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX activation_invites_organization_id_id_key ON npay.activation_invites USING btree (organization_id, id)
CREATE UNIQUE INDEX activation_invites_pkey ON npay.activation_invites USING btree (id)
CREATE UNIQUE INDEX activation_invites_token_digest_key ON npay.activation_invites USING btree (token_digest)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.adjustments

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| evidence_id | uuid | true |  |
| amount_minor | npay.positive_minor | true |  |
| kind | text | true |  |
| maker_id | uuid | true |  |
| checker_id | uuid | true |  |
| include_fee | boolean | true | false |

```sql
adjustments_check CHECK ((maker_id <> checker_id))
adjustments_evidence_id_key UNIQUE (evidence_id)
adjustments_kind_check CHECK ((kind = ANY (ARRAY['RETURN'::text, 'REFUND'::text])))
adjustments_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
adjustments_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
adjustments_organization_id_agent_id_transfer_id_evidence__fkey FOREIGN KEY (organization_id, agent_id, transfer_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
adjustments_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
adjustments_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
adjustments_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
adjustments_organization_id_id_key UNIQUE (organization_id, id)
adjustments_organization_id_maker_id_fkey FOREIGN KEY (organization_id, maker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
adjustments_pkey PRIMARY KEY (id)
CREATE INDEX fk_094ee249369bc6ccfae826f7a044e4b2 ON npay.adjustments USING btree (organization_id, agent_id, transfer_id, evidence_id)
CREATE INDEX fk_558f00ed9c755d529dc4bb7cdc894c49 ON npay.adjustments USING btree (organization_id, checker_id)
CREATE INDEX fk_9d37d4ebc32c6916cb7026208fb0d4f8 ON npay.adjustments USING btree (organization_id, maker_id)
CREATE INDEX fk_fd74719b9c7513863bfcd6c003669c4f ON npay.adjustments USING btree (organization_id, agent_id, transfer_id)
CREATE UNIQUE INDEX adjustments_evidence_id_key ON npay.adjustments USING btree (evidence_id)
CREATE UNIQUE INDEX adjustments_organization_id_agent_id_id_key ON npay.adjustments USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX adjustments_organization_id_id_key ON npay.adjustments USING btree (organization_id, id)
CREATE UNIQUE INDEX adjustments_pkey ON npay.adjustments USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.adjustments FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.agents

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| branch_id | uuid | true |  |
| code | text | true |  |
| status | text | true |  |
| limit_minor | npay.positive_minor | true |  |
| version | integer | true | 1 |

```sql
agents_organization_id_branch_id_fkey FOREIGN KEY (organization_id, branch_id) REFERENCES npay.branches(organization_id, id) ON DELETE RESTRICT
agents_organization_id_code_key UNIQUE (organization_id, code)
agents_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
agents_organization_id_id_key UNIQUE (organization_id, id)
agents_pkey PRIMARY KEY (id)
agents_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'ONBOARDING_REVIEW'::text, 'INVITED'::text, 'ACTIVATION_PENDING'::text, 'ACTIVE'::text, 'REJECTED'::text, 'SUSPENDED'::text, 'CLOSED'::text])))
agents_version_check CHECK ((version > 0))
CREATE INDEX fk_a2f88e112045773d2aa0fa455d743a21 ON npay.agents USING btree (organization_id, branch_id)
CREATE UNIQUE INDEX agents_organization_id_code_key ON npay.agents USING btree (organization_id, code)
CREATE UNIQUE INDEX agents_organization_id_id_key ON npay.agents USING btree (organization_id, id)
CREATE UNIQUE INDEX agents_pkey ON npay.agents USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, id)) WITH CHECK (npay_private.visible(organization_id, id))
```

## npay.agent_status_events

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| status | text | true |  |
| agent_version | integer | true |  |

```sql
agent_status_events_agent_id_agent_version_key UNIQUE (agent_id, agent_version)
agent_status_events_agent_version_check CHECK ((agent_version > 0))
agent_status_events_digest_check CHECK ((octet_length(digest) = 32))
agent_status_events_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
agent_status_events_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
agent_status_events_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
agent_status_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
agent_status_events_organization_id_id_key UNIQUE (organization_id, id)
agent_status_events_pkey PRIMARY KEY (id)
agent_status_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_fdb4ebb69e7e39de310e5279fa00db6f ON npay.agent_status_events USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX agent_status_events_agent_id_agent_version_key ON npay.agent_status_events USING btree (agent_id, agent_version)
CREATE UNIQUE INDEX agent_status_events_organization_id_agent_id_id_key ON npay.agent_status_events USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX agent_status_events_organization_id_id_key ON npay.agent_status_events USING btree (organization_id, id)
CREATE UNIQUE INDEX agent_status_events_pkey ON npay.agent_status_events USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.agent_status_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.allocation_notifications

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| allocation_id | uuid | true |  |
| journal_id | uuid | true |  |
| actor_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| delivered_at | timestamp with time zone | false |  |

```sql
allocation_notifications_allocation_id_key UNIQUE (allocation_id)
allocation_notifications_journal_id_key UNIQUE (journal_id)
allocation_notifications_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
allocation_notifications_organization_id_agent_id_allocati_fkey FOREIGN KEY (organization_id, agent_id, allocation_id) REFERENCES npay.allocations(organization_id, agent_id, id) ON DELETE RESTRICT
allocation_notifications_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
allocation_notifications_pkey PRIMARY KEY (id)
CREATE INDEX notification_actor ON npay.allocation_notifications USING btree (organization_id, actor_id)
CREATE INDEX notification_allocation ON npay.allocation_notifications USING btree (organization_id, agent_id, allocation_id)
CREATE INDEX notification_history ON npay.allocation_notifications USING btree (organization_id, agent_id, created_at DESC, id DESC)
CREATE INDEX notification_journal ON npay.allocation_notifications USING btree (organization_id, journal_id)
CREATE UNIQUE INDEX allocation_notifications_allocation_id_key ON npay.allocation_notifications USING btree (allocation_id)
CREATE UNIQUE INDEX allocation_notifications_journal_id_key ON npay.allocation_notifications USING btree (journal_id)
CREATE UNIQUE INDEX allocation_notifications_pkey ON npay.allocation_notifications USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.allocations

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| topup_id | uuid | false |  |
| amount_minor | npay.positive_minor | true |  |
| kind | text | true |  |
| status | text | true |  |
| maker_id | uuid | true |  |
| checker_id | uuid | false |  |
| version | integer | true | 1 |

```sql
allocations_check CHECK ((maker_id IS DISTINCT FROM checker_id))
allocations_kind_check CHECK ((kind = ANY (ARRAY['ALLOCATE'::text, 'RECOVER'::text])))
allocations_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
allocations_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
allocations_organization_id_agent_id_topup_id_fkey FOREIGN KEY (organization_id, agent_id, topup_id) REFERENCES npay.topup_requests(organization_id, agent_id, id) ON DELETE RESTRICT
allocations_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
allocations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
allocations_organization_id_id_key UNIQUE (organization_id, id)
allocations_organization_id_maker_id_fkey FOREIGN KEY (organization_id, maker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
allocations_pkey PRIMARY KEY (id)
allocations_status_check CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'APPROVED'::text, 'POSTED'::text, 'REJECTED'::text, 'CANCELLED'::text])))
allocations_topup_id_key UNIQUE (topup_id)
allocations_version_check CHECK ((version > 0))
CREATE INDEX fk_06c56374c27d3efab8ad225e2809058b ON npay.allocations USING btree (organization_id, maker_id)
CREATE INDEX fk_43bab17b7e53253bf1e40702f550038c ON npay.allocations USING btree (organization_id, agent_id, topup_id)
CREATE INDEX fk_769286f199c16560945e68dc5262c06a ON npay.allocations USING btree (organization_id, checker_id)
CREATE UNIQUE INDEX allocations_organization_id_agent_id_id_key ON npay.allocations USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX allocations_organization_id_id_key ON npay.allocations USING btree (organization_id, id)
CREATE UNIQUE INDEX allocations_pkey ON npay.allocations USING btree (id)
CREATE UNIQUE INDEX allocations_topup_id_key ON npay.allocations USING btree (topup_id)
CREATE TRIGGER protect_terms BEFORE UPDATE ON npay.allocations FOR EACH ROW EXECUTE FUNCTION npay_private.protect_allocation_terms()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.approval_actions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| allocation_id | uuid | true |  |
| action | text | true |  |
| intent_version | integer | true |  |

```sql
approval_actions_action_check CHECK ((action = ANY (ARRAY['REQUESTED'::text, 'APPROVED'::text, 'REJECTED'::text, 'CANCELLED'::text])))
approval_actions_allocation_id_intent_version_key UNIQUE (allocation_id, intent_version)
approval_actions_digest_check CHECK ((octet_length(digest) = 32))
approval_actions_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
approval_actions_organization_id_agent_id_allocation_id_fkey FOREIGN KEY (organization_id, agent_id, allocation_id) REFERENCES npay.allocations(organization_id, agent_id, id) ON DELETE RESTRICT
approval_actions_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
approval_actions_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
approval_actions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
approval_actions_organization_id_id_key UNIQUE (organization_id, id)
approval_actions_pkey PRIMARY KEY (id)
approval_actions_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_0fc8407d3854ce7cd4f78a3a93cba99b ON npay.approval_actions USING btree (organization_id, actor_id)
CREATE INDEX fk_d077f69a7c0347cf8aac09f813c7ae71 ON npay.approval_actions USING btree (organization_id, agent_id, allocation_id)
CREATE UNIQUE INDEX approval_actions_allocation_id_intent_version_key ON npay.approval_actions USING btree (allocation_id, intent_version)
CREATE UNIQUE INDEX approval_actions_organization_id_agent_id_id_key ON npay.approval_actions USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX approval_actions_organization_id_id_key ON npay.approval_actions USING btree (organization_id, id)
CREATE UNIQUE INDEX approval_actions_pkey ON npay.approval_actions USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.approval_actions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.audit_events

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| actor_id | uuid | true |  |
| action | text | true |  |
| subject_id | uuid | true |  |
| journal_id | uuid | false |  |

```sql
audit_events_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
audit_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
audit_events_organization_id_id_key UNIQUE (organization_id, id)
audit_events_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
audit_events_pkey PRIMARY KEY (id)
CREATE INDEX fk_77a48a72df41c617d35ad192e5e589a6 ON npay.audit_events USING btree (organization_id, journal_id)
CREATE INDEX fk_83d30d4c56e7400784f1425459866f17 ON npay.audit_events USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX audit_events_organization_id_id_key ON npay.audit_events USING btree (organization_id, id)
CREATE UNIQUE INDEX audit_events_pkey ON npay.audit_events USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.audit_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.balance_snapshots

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| provider_id | uuid | true |  |
| available_minor | bigint | true |  |
| as_of | timestamp with time zone | true |  |
| settled_watermark | bigint | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| watermark_policy | text | true | 'CONFIRMED_NET_CAPACITY_AED'::text |

```sql
balance_snapshots_available_minor_check CHECK ((available_minor >= 0))
balance_snapshots_digest_check CHECK ((octet_length(digest) = 32))
balance_snapshots_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
balance_snapshots_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
balance_snapshots_organization_id_id_key UNIQUE (organization_id, id)
balance_snapshots_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
balance_snapshots_organization_id_source_digest_key UNIQUE (organization_id, source, digest)
balance_snapshots_pkey PRIMARY KEY (id)
balance_snapshots_settled_watermark_check CHECK ((settled_watermark >= 0))
balance_snapshots_watermark_policy_check CHECK ((watermark_policy = 'CONFIRMED_NET_CAPACITY_AED'::text))
CREATE INDEX fk_2098bf2ce9b6e66d87fd86932e599239 ON npay.balance_snapshots USING btree (organization_id, actor_id)
CREATE INDEX fk_3621eb086d957015614f8586a9463a3f ON npay.balance_snapshots USING btree (organization_id, provider_id)
CREATE INDEX latest_snapshot ON npay.balance_snapshots USING btree (organization_id, as_of DESC, id DESC)
CREATE UNIQUE INDEX balance_snapshots_organization_id_id_key ON npay.balance_snapshots USING btree (organization_id, id)
CREATE UNIQUE INDEX balance_snapshots_organization_id_source_digest_key ON npay.balance_snapshots USING btree (organization_id, source, digest)
CREATE UNIQUE INDEX balance_snapshots_pkey ON npay.balance_snapshots USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.balance_snapshots FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.beneficiaries

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| customer_id | uuid | true |  |
| encrypted_wallet | bytea | true |  |
| key_version | integer | true |  |
| route | text | true |  |
| version | integer | true | 1 |

```sql
beneficiaries_organization_id_agent_id_customer_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id) REFERENCES npay.customers(organization_id, agent_id, id) ON DELETE RESTRICT
beneficiaries_organization_id_agent_id_customer_id_id_key UNIQUE (organization_id, agent_id, customer_id, id)
beneficiaries_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
beneficiaries_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
beneficiaries_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
beneficiaries_organization_id_id_key UNIQUE (organization_id, id)
beneficiaries_pkey PRIMARY KEY (id)
beneficiaries_route_check CHECK ((route = ANY (ARRAY['BDT_BKASH'::text, 'PHP_GCASH'::text])))
beneficiaries_version_check CHECK ((version > 0))
CREATE UNIQUE INDEX beneficiaries_organization_id_agent_id_customer_id_id_key ON npay.beneficiaries USING btree (organization_id, agent_id, customer_id, id)
CREATE UNIQUE INDEX beneficiaries_organization_id_agent_id_id_key ON npay.beneficiaries USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX beneficiaries_organization_id_id_key ON npay.beneficiaries USING btree (organization_id, id)
CREATE UNIQUE INDEX beneficiaries_pkey ON npay.beneficiaries USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.beneficiary_versions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| beneficiary_id | uuid | true |  |
| revision | integer | true |  |
| encrypted_wallet | bytea | true |  |
| key_version | integer | true |  |
| route | text | true |  |

```sql
beneficiary_versions_digest_check CHECK ((octet_length(digest) = 32))
beneficiary_versions_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
beneficiary_versions_organization_id_agent_id_beneficiary__fkey FOREIGN KEY (organization_id, agent_id, beneficiary_id) REFERENCES npay.beneficiaries(organization_id, agent_id, id) ON DELETE RESTRICT
beneficiary_versions_organization_id_agent_id_beneficiary_i_key UNIQUE (organization_id, agent_id, beneficiary_id, revision)
beneficiary_versions_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
beneficiary_versions_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
beneficiary_versions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
beneficiary_versions_organization_id_id_key UNIQUE (organization_id, id)
beneficiary_versions_pkey PRIMARY KEY (id)
beneficiary_versions_revision_check CHECK ((revision > 0))
beneficiary_versions_route_check CHECK ((route = ANY (ARRAY['BDT_BKASH'::text, 'PHP_GCASH'::text])))
beneficiary_versions_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_36d5db3f541538af3e9bef7c6e068c59 ON npay.beneficiary_versions USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX beneficiary_versions_organization_id_agent_id_beneficiary_i_key ON npay.beneficiary_versions USING btree (organization_id, agent_id, beneficiary_id, revision)
CREATE UNIQUE INDEX beneficiary_versions_organization_id_agent_id_id_key ON npay.beneficiary_versions USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX beneficiary_versions_organization_id_id_key ON npay.beneficiary_versions USING btree (organization_id, id)
CREATE UNIQUE INDEX beneficiary_versions_pkey ON npay.beneficiary_versions USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.beneficiary_versions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.branches

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| name | text | true |  |
| country | text | true |  |

```sql
branches_country_fkey FOREIGN KEY (country) REFERENCES npay.countries(code) ON DELETE RESTRICT
branches_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
branches_organization_id_id_key UNIQUE (organization_id, id)
branches_pkey PRIMARY KEY (id)
CREATE INDEX fk_19bce3f984a729907171510fb046c77a ON npay.branches USING btree (country)
CREATE UNIQUE INDEX branches_organization_id_id_key ON npay.branches USING btree (organization_id, id)
CREATE UNIQUE INDEX branches_pkey ON npay.branches USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.command_results

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| actor_id | uuid | true |  |
| key | text | true |  |
| command | text | true |  |
| subject_id | uuid | true |  |
| journal_id | uuid | true |  |
| balance_minor | bigint | true |  |
| payload_digest | bytea | false | sha256((uuid_send(subject_id) &#124;&#124; int4send(
CASE command
    WHEN 'issue'::text THEN 1
    WHEN 'allocation'::text THEN 2
    WHEN 'reserve'::text THEN 3
    WHEN 'adjustment'::text THEN 4
    ELSE 5
END))) |

```sql
command_results_key_check CHECK (((length(key) >= 8) AND (length(key) <= 128)))
command_results_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
command_results_organization_id_actor_id_key_key UNIQUE (organization_id, actor_id, key)
command_results_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
command_results_organization_id_id_key UNIQUE (organization_id, id)
command_results_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
command_results_pkey PRIMARY KEY (id)
CREATE INDEX fk_21944f2e9346b4bf3f19c6370c05d0bb ON npay.command_results USING btree (organization_id, journal_id)
CREATE UNIQUE INDEX command_results_organization_id_actor_id_key_key ON npay.command_results USING btree (organization_id, actor_id, key)
CREATE UNIQUE INDEX command_results_organization_id_id_key ON npay.command_results USING btree (organization_id, id)
CREATE UNIQUE INDEX command_results_pkey ON npay.command_results USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.command_results FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
CREATE TRIGGER notify_allocation AFTER INSERT ON npay.command_results FOR EACH ROW EXECUTE FUNCTION npay_private.capture_allocation()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.commission_accruals

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| policy_id | uuid | true |  |
| amount_minor | bigint | true |  |
| reversed_minor | bigint | true | 0 |
| version | integer | true | 1 |

```sql
commission_accruals_amount_minor_check CHECK ((amount_minor >= 0))
commission_accruals_check CHECK (((reversed_minor >= 0) AND (reversed_minor <= amount_minor)))
commission_accruals_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
commission_accruals_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
commission_accruals_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
commission_accruals_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
commission_accruals_organization_id_id_key UNIQUE (organization_id, id)
commission_accruals_organization_id_policy_id_fkey FOREIGN KEY (organization_id, policy_id) REFERENCES npay.policies(organization_id, id) ON DELETE RESTRICT
commission_accruals_pkey PRIMARY KEY (id)
commission_accruals_transfer_id_key UNIQUE (transfer_id)
commission_accruals_version_check CHECK ((version > 0))
CREATE INDEX fk_644bc4e48e21df6da27596ffd3a97891 ON npay.commission_accruals USING btree (organization_id, policy_id)
CREATE INDEX fk_cf72972fc5c1d90419cae84cc7a4f6e4 ON npay.commission_accruals USING btree (organization_id, agent_id, transfer_id)
CREATE UNIQUE INDEX commission_accruals_organization_id_agent_id_id_key ON npay.commission_accruals USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX commission_accruals_organization_id_id_key ON npay.commission_accruals USING btree (organization_id, id)
CREATE UNIQUE INDEX commission_accruals_pkey ON npay.commission_accruals USING btree (id)
CREATE UNIQUE INDEX commission_accruals_transfer_id_key ON npay.commission_accruals USING btree (transfer_id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.compliance_cases

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| version | integer | true | 1 |
| customer_id | uuid | true |  |
| status | text | true |  |

```sql
compliance_cases_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
compliance_cases_organization_id_agent_id_customer_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id) REFERENCES npay.customers(organization_id, agent_id, id) ON DELETE RESTRICT
compliance_cases_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
compliance_cases_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
compliance_cases_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
compliance_cases_organization_id_id_key UNIQUE (organization_id, id)
compliance_cases_pkey PRIMARY KEY (id)
compliance_cases_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'HELD'::text, 'RESOLVED'::text])))
compliance_cases_version_check CHECK ((version > 0))
CREATE INDEX fk_bd552e7828eff9483111216404f039e5 ON npay.compliance_cases USING btree (organization_id, actor_id)
CREATE INDEX fk_ec413669df941570c3cf6aa8d3f9ffda ON npay.compliance_cases USING btree (organization_id, agent_id, customer_id)
CREATE UNIQUE INDEX compliance_cases_organization_id_agent_id_id_key ON npay.compliance_cases USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX compliance_cases_organization_id_id_key ON npay.compliance_cases USING btree (organization_id, id)
CREATE UNIQUE INDEX compliance_cases_pkey ON npay.compliance_cases USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.compliance_decisions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| case_id | uuid | true |  |
| decision | text | true |  |

```sql
compliance_decisions_decision_check CHECK ((decision = ANY (ARRAY['HOLD'::text, 'CLEAR'::text, 'REJECT'::text])))
compliance_decisions_digest_check CHECK ((octet_length(digest) = 32))
compliance_decisions_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
compliance_decisions_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.compliance_cases(organization_id, agent_id, id) ON DELETE RESTRICT
compliance_decisions_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
compliance_decisions_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
compliance_decisions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
compliance_decisions_organization_id_id_key UNIQUE (organization_id, id)
compliance_decisions_pkey PRIMARY KEY (id)
compliance_decisions_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_3bbe42cbfc5a163adbd5d2c7e83cfb2d ON npay.compliance_decisions USING btree (organization_id, agent_id, case_id)
CREATE INDEX fk_857fe09cb5ffde070ce792b25e31fe29 ON npay.compliance_decisions USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX compliance_decisions_organization_id_agent_id_id_key ON npay.compliance_decisions USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX compliance_decisions_organization_id_id_key ON npay.compliance_decisions USING btree (organization_id, id)
CREATE UNIQUE INDEX compliance_decisions_pkey ON npay.compliance_decisions USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.compliance_decisions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.consents

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| quote_id | uuid | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
consents_digest_check CHECK ((octet_length(digest) = 32))
consents_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
consents_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
consents_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
consents_organization_id_agent_id_quote_id_fkey FOREIGN KEY (organization_id, agent_id, quote_id) REFERENCES npay.quotes(organization_id, agent_id, id) ON DELETE RESTRICT
consents_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
consents_organization_id_id_key UNIQUE (organization_id, id)
consents_pkey PRIMARY KEY (id)
consents_quote_id_key UNIQUE (quote_id)
CREATE INDEX fk_50c095a96579053a5481f189def985d4 ON npay.consents USING btree (organization_id, actor_id)
CREATE INDEX fk_525edafe08b9299c76c693ad9325077e ON npay.consents USING btree (organization_id, agent_id, quote_id)
CREATE UNIQUE INDEX consents_organization_id_agent_id_id_key ON npay.consents USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX consents_organization_id_id_key ON npay.consents USING btree (organization_id, id)
CREATE UNIQUE INDEX consents_pkey ON npay.consents USING btree (id)
CREATE UNIQUE INDEX consents_quote_id_key ON npay.consents USING btree (quote_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.consents FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.countries

Owner `npay_owner`. FORCE RLS false. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_worker=r/npay_owner,npay_reconciler=r/npay_owner,npay_auditor=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| code | text | true |  |

```sql
countries_code_check CHECK ((code ~ '^[A-Z]{2}$'::text))
countries_pkey PRIMARY KEY (code)
CREATE UNIQUE INDEX countries_pkey ON npay.countries USING btree (code)
```

## npay.currencies

Owner `npay_owner`. FORCE RLS false. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_worker=r/npay_owner,npay_reconciler=r/npay_owner,npay_auditor=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| code | text | true |  |
| scale | smallint | true |  |

```sql
currencies_code_check CHECK ((code ~ '^[A-Z]{3}$'::text))
currencies_pkey PRIMARY KEY (code)
currencies_scale_check CHECK (((scale >= 0) AND (scale <= 4)))
CREATE UNIQUE INDEX currencies_pkey ON npay.currencies USING btree (code)
```

## npay.customer_contacts

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| customer_id | uuid | true |  |
| kind | text | true |  |
| ciphertext | bytea | true |  |
| key_version | integer | true |  |
| verified_at | timestamp with time zone | false |  |

```sql
customer_contacts_digest_check CHECK ((octet_length(digest) = 32))
customer_contacts_key_version_check CHECK ((key_version > 0))
customer_contacts_kind_check CHECK ((kind = ANY (ARRAY['PHONE'::text, 'EMAIL'::text])))
customer_contacts_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
customer_contacts_organization_id_agent_id_customer_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id) REFERENCES npay.customers(organization_id, agent_id, id) ON DELETE RESTRICT
customer_contacts_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
customer_contacts_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
customer_contacts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
customer_contacts_organization_id_id_key UNIQUE (organization_id, id)
customer_contacts_pkey PRIMARY KEY (id)
customer_contacts_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_6646686af94c8df53a06d2bb58a2b425 ON npay.customer_contacts USING btree (organization_id, actor_id)
CREATE INDEX fk_b97ccb637f32eabf3b68c965f46fcac5 ON npay.customer_contacts USING btree (organization_id, agent_id, customer_id)
CREATE UNIQUE INDEX customer_contacts_organization_id_agent_id_id_key ON npay.customer_contacts USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX customer_contacts_organization_id_id_key ON npay.customer_contacts USING btree (organization_id, id)
CREATE UNIQUE INDEX customer_contacts_pkey ON npay.customer_contacts USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.customer_contacts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.customers

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| uin | uuid | true |  |
| actor_id | uuid | true |  |
| encrypted_profile | bytea | true |  |
| key_version | integer | true |  |
| dedup_version | integer | true |  |
| identifier_hmac | bytea | true |  |
| phone_verified_at | timestamp with time zone | false |  |
| consent_at | timestamp with time zone | false |  |
| version | integer | true | 1 |

```sql
customers_identifier_hmac_check CHECK ((octet_length(identifier_hmac) = 32))
customers_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
customers_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
customers_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
customers_organization_id_dedup_version_identifier_hmac_key UNIQUE (organization_id, dedup_version, identifier_hmac)
customers_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
customers_organization_id_id_key UNIQUE (organization_id, id)
customers_organization_id_uin_key UNIQUE (organization_id, uin)
customers_pkey PRIMARY KEY (id)
customers_version_check CHECK ((version > 0))
CREATE INDEX fk_2016c70041c278586ea687ee2f4d20bf ON npay.customers USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX customers_organization_id_agent_id_id_key ON npay.customers USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX customers_organization_id_dedup_version_identifier_hmac_key ON npay.customers USING btree (organization_id, dedup_version, identifier_hmac)
CREATE UNIQUE INDEX customers_organization_id_id_key ON npay.customers USING btree (organization_id, id)
CREATE UNIQUE INDEX customers_organization_id_uin_key ON npay.customers USING btree (organization_id, uin)
CREATE UNIQUE INDEX customers_pkey ON npay.customers USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.entries

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| journal_id | uuid | true |  |
| account_id | uuid | true |  |
| book | text | true |  |
| currency | text | true |  |
| signed_minor | bigint | true |  |

```sql
entries_organization_id_account_id_book_currency_fkey FOREIGN KEY (organization_id, account_id, book, currency) REFERENCES npay.ledger_accounts(organization_id, id, book, currency) ON DELETE RESTRICT
entries_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
entries_organization_id_id_key UNIQUE (organization_id, id)
entries_organization_id_journal_id_book_fkey FOREIGN KEY (organization_id, journal_id, book) REFERENCES npay.journals(organization_id, id, book) ON DELETE RESTRICT
entries_pkey PRIMARY KEY (id)
entries_signed_minor_check CHECK ((signed_minor <> 0))
entry_balanced TRIGGER DEFERRABLE INITIALLY DEFERRED
CREATE INDEX account_history ON npay.entries USING btree (account_id, created_at, id)
CREATE INDEX fk_577c78ab167c62879f425dbf0ac47c25 ON npay.entries USING btree (organization_id, journal_id, book)
CREATE INDEX fk_a9494c2b5bb09d474c40c2d22c8c5d1c ON npay.entries USING btree (organization_id, account_id, book, currency)
CREATE UNIQUE INDEX entries_organization_id_id_key ON npay.entries USING btree (organization_id, id)
CREATE UNIQUE INDEX entries_pkey ON npay.entries USING btree (id)
CREATE CONSTRAINT TRIGGER entry_balanced AFTER INSERT ON npay.entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION npay_private.balance_check()
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.entries FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.funding_evidence

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| amount_minor | npay.positive_minor | true |  |
| checker_id | uuid | true |  |
| verified_at | timestamp with time zone | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
funding_evidence_check CHECK ((actor_id <> checker_id))
funding_evidence_digest_check CHECK ((octet_length(digest) = 32))
funding_evidence_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
funding_evidence_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
funding_evidence_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
funding_evidence_organization_id_id_key UNIQUE (organization_id, id)
funding_evidence_organization_id_source_digest_key UNIQUE (organization_id, source, digest)
funding_evidence_pkey PRIMARY KEY (id)
CREATE INDEX fk_1d52e844d460cc91339d47974f465959 ON npay.funding_evidence USING btree (organization_id, actor_id)
CREATE INDEX fk_a39d24bd783fb6ed4ad0caeb00363685 ON npay.funding_evidence USING btree (organization_id, checker_id)
CREATE UNIQUE INDEX funding_evidence_organization_id_id_key ON npay.funding_evidence USING btree (organization_id, id)
CREATE UNIQUE INDEX funding_evidence_organization_id_source_digest_key ON npay.funding_evidence USING btree (organization_id, source, digest)
CREATE UNIQUE INDEX funding_evidence_pkey ON npay.funding_evidence USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.funding_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.holds

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | false |  |
| active | boolean | true |  |
| reason | text | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
holds_digest_check CHECK ((octet_length(digest) = 32))
holds_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
holds_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
holds_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
holds_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
holds_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
holds_organization_id_id_key UNIQUE (organization_id, id)
holds_pkey PRIMARY KEY (id)
CREATE INDEX active_holds ON npay.holds USING btree (organization_id, agent_id, transfer_id) WHERE active
CREATE INDEX fk_96029647178999e42b63e2b193c66122 ON npay.holds USING btree (organization_id, agent_id, transfer_id)
CREATE INDEX fk_dbc00d70e43099f00d6b139dc868dddf ON npay.holds USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX holds_organization_id_agent_id_id_key ON npay.holds USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX holds_organization_id_id_key ON npay.holds USING btree (organization_id, id)
CREATE UNIQUE INDEX holds_pkey ON npay.holds USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.identity_checks

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| case_id | uuid | true |  |
| kind | text | true |  |
| passed | boolean | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
identity_checks_case_id_kind_key UNIQUE (case_id, kind)
identity_checks_digest_check CHECK ((octet_length(digest) = 32))
identity_checks_kind_check CHECK ((kind = ANY (ARRAY['GOVERNMENT'::text, 'AML'::text, 'OCR_REVIEW'::text])))
identity_checks_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
identity_checks_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, id) ON DELETE RESTRICT
identity_checks_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
identity_checks_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
identity_checks_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
identity_checks_organization_id_id_key UNIQUE (organization_id, id)
identity_checks_pkey PRIMARY KEY (id)
CREATE INDEX fk_241fb516b578c7af9341ec083b7ced50 ON npay.identity_checks USING btree (organization_id, actor_id)
CREATE INDEX fk_25653969d39eae6e91ca43fb06ce7504 ON npay.identity_checks USING btree (organization_id, agent_id, case_id)
CREATE UNIQUE INDEX identity_checks_case_id_kind_key ON npay.identity_checks USING btree (case_id, kind)
CREATE UNIQUE INDEX identity_checks_organization_id_agent_id_id_key ON npay.identity_checks USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX identity_checks_organization_id_id_key ON npay.identity_checks USING btree (organization_id, id)
CREATE UNIQUE INDEX identity_checks_pkey ON npay.identity_checks USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.identity_checks FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.journals

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| book | text | true |  |
| event_ref | text | true |  |
| actor_id | uuid | true |  |
| backing_snapshot_id | uuid | false |  |
| reverses_id | uuid | false |  |
| subject_id | uuid | true |  |
| evidence_id | uuid | false |  |

```sql
journal_balanced TRIGGER DEFERRABLE INITIALLY DEFERRED
journals_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
journals_organization_id_backing_snapshot_id_fkey FOREIGN KEY (organization_id, backing_snapshot_id) REFERENCES npay.balance_snapshots(organization_id, id) ON DELETE RESTRICT
journals_organization_id_event_ref_key UNIQUE (organization_id, event_ref)
journals_organization_id_evidence_id_fkey FOREIGN KEY (organization_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, id) ON DELETE RESTRICT
journals_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
journals_organization_id_id_book_key UNIQUE (organization_id, id, book)
journals_organization_id_id_key UNIQUE (organization_id, id)
journals_organization_id_reverses_id_fkey FOREIGN KEY (organization_id, reverses_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
journals_pkey PRIMARY KEY (id)
CREATE INDEX fk_11b35d5047c38615ea942d48d2bb6386 ON npay.journals USING btree (organization_id, backing_snapshot_id)
CREATE INDEX fk_1baaaa4353c06ff5452b048c7c3f64ae ON npay.journals USING btree (organization_id, evidence_id)
CREATE INDEX fk_4543e274310e186f5daa847d66d2f72f ON npay.journals USING btree (organization_id, reverses_id)
CREATE INDEX fk_aef39d87ad0084fa2c8afb0035601460 ON npay.journals USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX journals_organization_id_event_ref_key ON npay.journals USING btree (organization_id, event_ref)
CREATE UNIQUE INDEX journals_organization_id_id_book_key ON npay.journals USING btree (organization_id, id, book)
CREATE UNIQUE INDEX journals_organization_id_id_key ON npay.journals USING btree (organization_id, id)
CREATE UNIQUE INDEX journals_pkey ON npay.journals USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.journals FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT ON npay.journals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION npay_private.balance_check()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.kyc_cases

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| customer_id | uuid | true |  |
| dob | date | true |  |
| issued_on | date | true |  |
| valid_until | date | true |  |
| status | text | true |  |
| reviewer_id | uuid | false |  |
| submitted_by | uuid | true |  |
| verified_at | timestamp with time zone | false |  |
| screening_clear | boolean | true | false |
| version | integer | true | 1 |

```sql
kyc_cases_check CHECK (((dob < issued_on) AND (issued_on < valid_until)))
kyc_cases_check1 CHECK ((reviewer_id IS DISTINCT FROM submitted_by))
kyc_cases_organization_id_agent_id_customer_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id) REFERENCES npay.customers(organization_id, agent_id, id) ON DELETE RESTRICT
kyc_cases_organization_id_agent_id_customer_id_id_key UNIQUE (organization_id, agent_id, customer_id, id)
kyc_cases_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
kyc_cases_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
kyc_cases_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
kyc_cases_organization_id_id_key UNIQUE (organization_id, id)
kyc_cases_organization_id_reviewer_id_fkey FOREIGN KEY (organization_id, reviewer_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
kyc_cases_organization_id_submitted_by_fkey FOREIGN KEY (organization_id, submitted_by) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
kyc_cases_pkey PRIMARY KEY (id)
kyc_cases_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'SUBMITTED'::text, 'VERIFICATION_PENDING'::text, 'COMPLIANCE_REVIEW'::text, 'APPROVED'::text, 'RESTRICTED'::text, 'REJECTED'::text, 'CHANGES_REQUIRED'::text, 'EXPIRED'::text])))
kyc_cases_version_check CHECK ((version > 0))
CREATE INDEX fk_3b6c3a85b37b5d2b954b41c15c801958 ON npay.kyc_cases USING btree (organization_id, reviewer_id)
CREATE INDEX fk_660f714c0c6c9d8c6447ad908c373f7f ON npay.kyc_cases USING btree (organization_id, submitted_by)
CREATE INDEX pending_kyc ON npay.kyc_cases USING btree (organization_id, created_at, id) WHERE (status = 'COMPLIANCE_REVIEW'::text)
CREATE UNIQUE INDEX kyc_cases_organization_id_agent_id_customer_id_id_key ON npay.kyc_cases USING btree (organization_id, agent_id, customer_id, id)
CREATE UNIQUE INDEX kyc_cases_organization_id_agent_id_id_key ON npay.kyc_cases USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX kyc_cases_organization_id_id_key ON npay.kyc_cases USING btree (organization_id, id)
CREATE UNIQUE INDEX kyc_cases_pkey ON npay.kyc_cases USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.kyc_decisions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| case_id | uuid | true |  |
| case_version | integer | true |  |
| decision | text | true |  |

```sql
kyc_decisions_case_id_case_version_key UNIQUE (case_id, case_version)
kyc_decisions_decision_check CHECK ((decision = ANY (ARRAY['APPROVED'::text, 'REJECTED'::text, 'RESTRICTED'::text, 'CHANGES_REQUIRED'::text])))
kyc_decisions_digest_check CHECK ((octet_length(digest) = 32))
kyc_decisions_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
kyc_decisions_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, id) ON DELETE RESTRICT
kyc_decisions_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
kyc_decisions_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
kyc_decisions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
kyc_decisions_organization_id_id_key UNIQUE (organization_id, id)
kyc_decisions_pkey PRIMARY KEY (id)
kyc_decisions_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_38c4ab30601622f31ec0f3206ded3c6b ON npay.kyc_decisions USING btree (organization_id, agent_id, case_id)
CREATE INDEX fk_a780cf97e929dd297d63a6d16c8371bd ON npay.kyc_decisions USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX kyc_decisions_case_id_case_version_key ON npay.kyc_decisions USING btree (case_id, case_version)
CREATE UNIQUE INDEX kyc_decisions_organization_id_agent_id_id_key ON npay.kyc_decisions USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX kyc_decisions_organization_id_id_key ON npay.kyc_decisions USING btree (organization_id, id)
CREATE UNIQUE INDEX kyc_decisions_pkey ON npay.kyc_decisions USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.kyc_decisions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.kyc_documents

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| case_id | uuid | true |  |
| side | text | true |  |
| ciphertext | bytea | true |  |
| quality_pass | boolean | true |  |
| key_version | integer | true |  |
| legal_hold | boolean | true | false |
| retain_until | date | false |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
kyc_documents_case_id_side_key UNIQUE (case_id, side)
kyc_documents_digest_check CHECK ((octet_length(digest) = 32))
kyc_documents_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
kyc_documents_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, id) ON DELETE RESTRICT
kyc_documents_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
kyc_documents_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
kyc_documents_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
kyc_documents_organization_id_id_key UNIQUE (organization_id, id)
kyc_documents_pkey PRIMARY KEY (id)
kyc_documents_side_check CHECK ((side = ANY (ARRAY['front'::text, 'back'::text])))
CREATE INDEX fk_a32cd72cb2137beba9aff286bdbdb0e9 ON npay.kyc_documents USING btree (organization_id, actor_id)
CREATE INDEX fk_bb6155e1cf891f0d7c9814fee2450369 ON npay.kyc_documents USING btree (organization_id, agent_id, case_id)
CREATE UNIQUE INDEX kyc_documents_case_id_side_key ON npay.kyc_documents USING btree (case_id, side)
CREATE UNIQUE INDEX kyc_documents_organization_id_agent_id_id_key ON npay.kyc_documents USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX kyc_documents_organization_id_id_key ON npay.kyc_documents USING btree (organization_id, id)
CREATE UNIQUE INDEX kyc_documents_pkey ON npay.kyc_documents USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.kyc_documents FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.kyc_field_evidence

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| case_id | uuid | true |  |
| field_name | text | true |  |
| ciphertext | bytea | true |  |
| key_version | integer | true |  |

```sql
kyc_field_evidence_digest_check CHECK ((octet_length(digest) = 32))
kyc_field_evidence_key_version_check CHECK ((key_version > 0))
kyc_field_evidence_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
kyc_field_evidence_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, id) ON DELETE RESTRICT
kyc_field_evidence_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
kyc_field_evidence_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
kyc_field_evidence_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
kyc_field_evidence_organization_id_id_key UNIQUE (organization_id, id)
kyc_field_evidence_pkey PRIMARY KEY (id)
kyc_field_evidence_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_060fc303a516540e5961f16cc8a6cd80 ON npay.kyc_field_evidence USING btree (organization_id, agent_id, case_id)
CREATE INDEX fk_d0e862c5e1c2f3e20682f98e7b513a3b ON npay.kyc_field_evidence USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX kyc_field_evidence_organization_id_agent_id_id_key ON npay.kyc_field_evidence USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX kyc_field_evidence_organization_id_id_key ON npay.kyc_field_evidence USING btree (organization_id, id)
CREATE UNIQUE INDEX kyc_field_evidence_pkey ON npay.kyc_field_evidence USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.kyc_field_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.ledger_accounts

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| book | text | true |  |
| code | text | true |  |
| agent_id | uuid | false |  |
| currency | text | true |  |
| balance_minor | bigint | true | 0 |
| version | integer | true | 1 |

```sql
ledger_accounts_balance_minor_check CHECK ((balance_minor >= 0))
ledger_accounts_book_check CHECK ((book = ANY (ARRAY['CAPACITY'::text, 'SETTLEMENT'::text])))
ledger_accounts_check CHECK (((book <> 'CAPACITY'::text) OR ((currency = 'AED'::text) AND (code = ANY (ARRAY['TREASURY_AVAILABLE'::text, 'AGENT_AVAILABLE'::text, 'AGENT_RESERVED'::text, 'CAPACITY_CONSUMED'::text, 'CAPACITY_SOURCE'::text])) AND ((agent_id IS NOT NULL) = (code = ANY (ARRAY['AGENT_AVAILABLE'::text, 'AGENT_RESERVED'::text]))))))
ledger_accounts_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
ledger_accounts_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
ledger_accounts_organization_id_book_code_agent_id_currency_key UNIQUE NULLS NOT DISTINCT (organization_id, book, code, agent_id, currency)
ledger_accounts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
ledger_accounts_organization_id_id_book_currency_key UNIQUE (organization_id, id, book, currency)
ledger_accounts_organization_id_id_key UNIQUE (organization_id, id)
ledger_accounts_pkey PRIMARY KEY (id)
ledger_accounts_version_check CHECK ((version > 0))
CREATE INDEX fk_327908660852788a69341862d5926758 ON npay.ledger_accounts USING btree (organization_id, agent_id)
CREATE INDEX fk_b6170390515f790a253a47a3fa195c2c ON npay.ledger_accounts USING btree (currency)
CREATE UNIQUE INDEX ledger_accounts_organization_id_book_code_agent_id_currency_key ON npay.ledger_accounts USING btree (organization_id, book, code, agent_id, currency) NULLS NOT DISTINCT
CREATE UNIQUE INDEX ledger_accounts_organization_id_id_book_currency_key ON npay.ledger_accounts USING btree (organization_id, id, book, currency)
CREATE UNIQUE INDEX ledger_accounts_organization_id_id_key ON npay.ledger_accounts USING btree (organization_id, id)
CREATE UNIQUE INDEX ledger_accounts_pkey ON npay.ledger_accounts USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay_meta.schema_migrations

Owner `npay_owner`. FORCE RLS false. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_worker=r/npay_owner,npay_reconciler=r/npay_owner,npay_auditor=r/npay_owner,npay_migrator=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| sequence | integer | true |  |
| name | text | true |  |
| checksum | text | true |  |
| applied_at | timestamp with time zone | true | clock_timestamp() |
| runner_version | text | true |  |
| duration_ms | integer | true |  |

```sql
schema_migrations_checksum_check CHECK ((length(checksum) = 64))
schema_migrations_name_key UNIQUE (name)
schema_migrations_pkey PRIMARY KEY (sequence)
CREATE UNIQUE INDEX schema_migrations_name_key ON npay_meta.schema_migrations USING btree (name)
CREATE UNIQUE INDEX schema_migrations_pkey ON npay_meta.schema_migrations USING btree (sequence)
```

## npay.onboarding_evidence

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| encrypted_record | bytea | true |  |
| key_version | integer | true |  |

```sql
onboarding_evidence_digest_check CHECK ((octet_length(digest) = 32))
onboarding_evidence_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
onboarding_evidence_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
onboarding_evidence_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
onboarding_evidence_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
onboarding_evidence_organization_id_id_key UNIQUE (organization_id, id)
onboarding_evidence_pkey PRIMARY KEY (id)
CREATE INDEX fk_c1826de99efec237ee1333f0fd92df7d ON npay.onboarding_evidence USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX onboarding_evidence_organization_id_agent_id_id_key ON npay.onboarding_evidence USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX onboarding_evidence_organization_id_id_key ON npay.onboarding_evidence USING btree (organization_id, id)
CREATE UNIQUE INDEX onboarding_evidence_pkey ON npay.onboarding_evidence USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.organizations

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| name | text | true |  |
| frozen | boolean | true | false |
| version | integer | true | 1 |
| created_at | timestamp with time zone | true | now() |

```sql
organizations_pkey PRIMARY KEY (id)
CREATE UNIQUE INDEX organizations_pkey ON npay.organizations USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(id, NULL::uuid)) WITH CHECK (npay_private.visible(id, NULL::uuid))
```

## npay.outbox

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_worker=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| state | text | true |  |
| due_at | timestamp with time zone | true | now() |
| lease_until | timestamp with time zone | false |  |
| attempts | integer | true | 0 |

```sql
outbox_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
outbox_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
outbox_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
outbox_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
outbox_organization_id_id_key UNIQUE (organization_id, id)
outbox_pkey PRIMARY KEY (id)
outbox_state_check CHECK ((state = ANY (ARRAY['SUBMIT'::text, 'QUERY'::text, 'DONE'::text])))
outbox_transfer_id_key UNIQUE (transfer_id)
CREATE INDEX due_work ON npay.outbox USING btree (due_at, id) WHERE (state <> 'DONE'::text)
CREATE INDEX fk_f5d9c6c3818946cda380c0a31d109aca ON npay.outbox USING btree (organization_id, agent_id, transfer_id)
CREATE UNIQUE INDEX outbox_organization_id_agent_id_id_key ON npay.outbox USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX outbox_organization_id_id_key ON npay.outbox USING btree (organization_id, id)
CREATE UNIQUE INDEX outbox_pkey ON npay.outbox USING btree (id)
CREATE UNIQUE INDEX outbox_transfer_id_key ON npay.outbox USING btree (transfer_id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.payment_events

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| evidence_id | uuid | true |  |
| event_ref | text | true |  |
| status | text | true |  |

```sql
payment_events_digest_check CHECK ((octet_length(digest) = 32))
payment_events_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
payment_events_organization_id_agent_id_evidence_id_fkey FOREIGN KEY (organization_id, agent_id, evidence_id) REFERENCES npay.payment_evidence(organization_id, agent_id, id) ON DELETE RESTRICT
payment_events_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
payment_events_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
payment_events_organization_id_event_ref_key UNIQUE (organization_id, event_ref)
payment_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
payment_events_organization_id_id_key UNIQUE (organization_id, id)
payment_events_pkey PRIMARY KEY (id)
payment_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
payment_events_status_check CHECK ((status = ANY (ARRAY['OBSERVED'::text, 'VERIFIED'::text, 'REJECTED'::text, 'REVERSED'::text])))
CREATE INDEX fk_6d1d411b6f93229025c918254ec85ca4 ON npay.payment_events USING btree (organization_id, actor_id)
CREATE INDEX fk_a98446d3e9c0915041541707bae8d160 ON npay.payment_events USING btree (organization_id, agent_id, evidence_id)
CREATE UNIQUE INDEX payment_events_organization_id_agent_id_id_key ON npay.payment_events USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX payment_events_organization_id_event_ref_key ON npay.payment_events USING btree (organization_id, event_ref)
CREATE UNIQUE INDEX payment_events_organization_id_id_key ON npay.payment_events USING btree (organization_id, id)
CREATE UNIQUE INDEX payment_events_pkey ON npay.payment_events USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.payment_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.payment_evidence

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| quote_id | uuid | true |  |
| amount_minor | npay.positive_minor | true |  |
| verified | boolean | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
payment_evidence_digest_check CHECK ((octet_length(digest) = 32))
payment_evidence_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
payment_evidence_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
payment_evidence_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
payment_evidence_organization_id_agent_id_quote_id_fkey FOREIGN KEY (organization_id, agent_id, quote_id) REFERENCES npay.quotes(organization_id, agent_id, id) ON DELETE RESTRICT
payment_evidence_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
payment_evidence_organization_id_id_key UNIQUE (organization_id, id)
payment_evidence_organization_id_source_digest_key UNIQUE (organization_id, source, digest)
payment_evidence_pkey PRIMARY KEY (id)
payment_evidence_quote_id_key UNIQUE (quote_id)
CREATE INDEX fk_09699820dbe93f84d987b2b82739b866 ON npay.payment_evidence USING btree (organization_id, actor_id)
CREATE INDEX fk_a18e88f5fe23fc1a3900f4c3e263a0f3 ON npay.payment_evidence USING btree (organization_id, agent_id, quote_id)
CREATE UNIQUE INDEX payment_evidence_organization_id_agent_id_id_key ON npay.payment_evidence USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX payment_evidence_organization_id_id_key ON npay.payment_evidence USING btree (organization_id, id)
CREATE UNIQUE INDEX payment_evidence_organization_id_source_digest_key ON npay.payment_evidence USING btree (organization_id, source, digest)
CREATE UNIQUE INDEX payment_evidence_pkey ON npay.payment_evidence USING btree (id)
CREATE UNIQUE INDEX payment_evidence_quote_id_key ON npay.payment_evidence USING btree (quote_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.payment_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.policies

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| route | text | true |  |
| maker_id | uuid | true |  |
| checker_id | uuid | true |  |
| rate | numeric(24,10) | true |  |
| fee_minor | bigint | true |  |
| commission_factor | numeric(8,7) | true |  |
| limit_minor | npay.positive_minor | true |  |
| approved_at | timestamp with time zone | true |  |
| version | integer | true | 1 |
| refund_fee_allowed | boolean | true | false |

```sql
policies_check CHECK ((maker_id <> checker_id))
policies_commission_factor_check CHECK (((commission_factor >= (0)::numeric) AND (commission_factor <= (1)::numeric)))
policies_fee_minor_check CHECK (((fee_minor >= 0) AND (fee_minor <= '999999999999'::bigint)))
policies_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
policies_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
policies_organization_id_id_key UNIQUE (organization_id, id)
policies_organization_id_maker_id_fkey FOREIGN KEY (organization_id, maker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
policies_organization_id_route_version_key UNIQUE (organization_id, route, version)
policies_pkey PRIMARY KEY (id)
policies_rate_check CHECK ((rate > (0)::numeric))
policies_route_check CHECK ((route = ANY (ARRAY['BDT_BKASH'::text, 'PHP_GCASH'::text])))
policies_version_check CHECK ((version > 0))
CREATE INDEX fk_64adaf076bf2988d0bcef02545ba39ca ON npay.policies USING btree (organization_id, maker_id)
CREATE INDEX fk_b12a8209632f5134e479f35ecb0bd0b5 ON npay.policies USING btree (organization_id, checker_id)
CREATE UNIQUE INDEX policies_organization_id_id_key ON npay.policies USING btree (organization_id, id)
CREATE UNIQUE INDEX policies_organization_id_route_version_key ON npay.policies USING btree (organization_id, route, version)
CREATE UNIQUE INDEX policies_pkey ON npay.policies USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.policies FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.principals

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| subject | text | true |  |
| role | text | true |  |
| agent_id | uuid | false |  |
| active | boolean | true | true |
| version | integer | true | 1 |
| issuer | text | true | 'LOCAL_MOCK'::text |

```sql
principals_check CHECK (((role = 'agent'::text) = (agent_id IS NOT NULL)))
principals_issuer_subject_key UNIQUE (issuer, subject)
principals_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
principals_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
principals_organization_id_id_key UNIQUE (organization_id, id)
principals_organization_id_subject_key UNIQUE (organization_id, subject)
principals_pkey PRIMARY KEY (id)
principals_role_check CHECK ((role = ANY (ARRAY['master'::text, 'maker'::text, 'checker'::text, 'compliance'::text, 'agent'::text, 'worker'::text, 'reconciler'::text, 'auditor'::text])))
principals_version_check CHECK ((version > 0))
CREATE INDEX fk_348171085cbc1aa67b8ef38751655a7f ON npay.principals USING btree (organization_id, agent_id)
CREATE UNIQUE INDEX principals_issuer_subject_key ON npay.principals USING btree (issuer, subject)
CREATE UNIQUE INDEX principals_organization_id_id_key ON npay.principals USING btree (organization_id, id)
CREATE UNIQUE INDEX principals_organization_id_subject_key ON npay.principals USING btree (organization_id, subject)
CREATE UNIQUE INDEX principals_pkey ON npay.principals USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay_private.integration_payloads

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| evidence_id | uuid | true |  |
| ciphertext | bytea | true |  |
| key_version | integer | true |  |
| created_at | timestamp with time zone | true | now() |
| retain_until | date | false |  |
| legal_hold | boolean | true | false |

```sql
integration_payloads_organization_id_evidence_id_fkey FOREIGN KEY (organization_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, id) ON DELETE RESTRICT
integration_payloads_pkey PRIMARY KEY (id)
CREATE INDEX fk_75d2f97785da73db96bad0a0adffbaae ON npay_private.integration_payloads USING btree (organization_id, evidence_id)
CREATE UNIQUE INDEX integration_payloads_pkey ON npay_private.integration_payloads USING btree (id)
internal USING (true) WITH CHECK (true)
```

## npay_private.local_operator_keys

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| principal_id | uuid | true |  |
| operator_name | text | true |  |
| enrolled_role | text | true |  |
| agent_id | uuid | false |  |
| invite_digest | bytea | false |  |
| invite_until | timestamp with time zone | true |  |
| credential_id | text | false |  |
| public_key | bytea | false |  |
| sign_count | bigint | true | 0 |
| enrolled_at | timestamp with time zone | false |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| created_by | name | true | SESSION_USER |
| revoked_at | timestamp with time zone | false |  |

```sql
local_operator_keys_check CHECK (((enrolled_role = 'agent'::text) = (agent_id IS NOT NULL)))
local_operator_keys_check1 CHECK ((((enrolled_at IS NULL) AND (credential_id IS NULL) AND (public_key IS NULL) AND (invite_digest IS NOT NULL)) OR ((enrolled_at IS NOT NULL) AND (credential_id IS NOT NULL) AND (public_key IS NOT NULL) AND (invite_digest IS NULL))))
local_operator_keys_credential_id_check CHECK ((((length(credential_id) >= 1) AND (length(credential_id) <= 1400)) AND (credential_id ~ '^[A-Za-z0-9_-]+$'::text)))
local_operator_keys_credential_id_key UNIQUE (credential_id)
local_operator_keys_enrolled_role_check CHECK ((enrolled_role = ANY (ARRAY['agent'::text, 'maker'::text, 'checker'::text])))
local_operator_keys_invite_digest_check CHECK ((octet_length(invite_digest) = 32))
local_operator_keys_invite_digest_key UNIQUE (invite_digest)
local_operator_keys_operator_name_check CHECK (((length(operator_name) >= 2) AND (length(operator_name) <= 100)))
local_operator_keys_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
local_operator_keys_organization_id_principal_id_fkey FOREIGN KEY (organization_id, principal_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
local_operator_keys_organization_id_principal_id_id_key UNIQUE (organization_id, principal_id, id)
local_operator_keys_pkey PRIMARY KEY (id)
local_operator_keys_public_key_check CHECK (((octet_length(public_key) >= 32) AND (octet_length(public_key) <= 2048)))
local_operator_keys_sign_count_check CHECK (((sign_count >= 0) AND (sign_count <= '4294967295'::bigint)))
CREATE UNIQUE INDEX local_operator_current_key ON npay_private.local_operator_keys USING btree (principal_id) WHERE (revoked_at IS NULL)
CREATE UNIQUE INDEX local_operator_keys_credential_id_key ON npay_private.local_operator_keys USING btree (credential_id)
CREATE UNIQUE INDEX local_operator_keys_invite_digest_key ON npay_private.local_operator_keys USING btree (invite_digest)
CREATE UNIQUE INDEX local_operator_keys_organization_id_principal_id_id_key ON npay_private.local_operator_keys USING btree (organization_id, principal_id, id)
CREATE UNIQUE INDEX local_operator_keys_pkey ON npay_private.local_operator_keys USING btree (id)
owner_access USING (true) WITH CHECK (true)
```

## npay_private.local_operator_sessions

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| principal_id | uuid | true |  |
| key_id | uuid | true |  |
| token_digest | bytea | true |  |
| challenge_digest | bytea | true |  |
| verified_at | timestamp with time zone | true |  |
| expires_at | timestamp with time zone | true |  |
| revoked_at | timestamp with time zone | false |  |

```sql
local_operator_sessions_challenge_digest_check CHECK ((octet_length(challenge_digest) = 32))
local_operator_sessions_challenge_digest_key UNIQUE (challenge_digest)
local_operator_sessions_check CHECK (((expires_at > verified_at) AND (expires_at <= (verified_at + '00:15:00'::interval))))
local_operator_sessions_organization_id_principal_id_key_i_fkey FOREIGN KEY (organization_id, principal_id, key_id) REFERENCES npay_private.local_operator_keys(organization_id, principal_id, id) ON DELETE RESTRICT
local_operator_sessions_pkey PRIMARY KEY (id)
local_operator_sessions_token_digest_check CHECK ((octet_length(token_digest) = 32))
local_operator_sessions_token_digest_key UNIQUE (token_digest)
CREATE INDEX local_sessions_by_key ON npay_private.local_operator_sessions USING btree (key_id, expires_at)
CREATE UNIQUE INDEX local_operator_sessions_challenge_digest_key ON npay_private.local_operator_sessions USING btree (challenge_digest)
CREATE UNIQUE INDEX local_operator_sessions_pkey ON npay_private.local_operator_sessions USING btree (id)
CREATE UNIQUE INDEX local_operator_sessions_token_digest_key ON npay_private.local_operator_sessions USING btree (token_digest)
owner_access USING (true) WITH CHECK (true)
```

## npay_private.local_passkey_issuer

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| name | text | true |  |
| key_digest | bytea | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| created_by | name | true | SESSION_USER |

```sql
local_passkey_issuer_key_digest_check CHECK ((octet_length(key_digest) = 32))
local_passkey_issuer_name_check CHECK ((name = 'npay-local'::text))
local_passkey_issuer_name_key UNIQUE (name)
local_passkey_issuer_pkey PRIMARY KEY (id)
CREATE UNIQUE INDEX local_passkey_issuer_name_key ON npay_private.local_passkey_issuer USING btree (name)
CREATE UNIQUE INDEX local_passkey_issuer_pkey ON npay_private.local_passkey_issuer USING btree (id)
owner_access USING (true) WITH CHECK (true)
```

## npay_private.observation_inbox

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| evidence_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| processed_at | timestamp with time zone | false |  |

```sql
observation_inbox_evidence_id_key UNIQUE (evidence_id)
observation_inbox_organization_id_evidence_id_fkey FOREIGN KEY (organization_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, id) ON DELETE RESTRICT
observation_inbox_pkey PRIMARY KEY (id)
CREATE INDEX fk_f231fa9dd30be0d5bd979deed572bf9c ON npay_private.observation_inbox USING btree (organization_id, evidence_id)
CREATE INDEX pending_observations ON npay_private.observation_inbox USING btree (created_at, id) WHERE (processed_at IS NULL)
CREATE UNIQUE INDEX observation_inbox_evidence_id_key ON npay_private.observation_inbox USING btree (evidence_id)
CREATE UNIQUE INDEX observation_inbox_pkey ON npay_private.observation_inbox USING btree (id)
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_actions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| actor_id | uuid | true |  |
| action | text | true |  |
| request_key | text | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |

```sql
sandbox_actions_action_check CHECK ((action = ANY (ARRAY['CANCEL'::text, 'RECHECK'::text])))
sandbox_actions_organization_id_actor_id_action_request_key_key UNIQUE (organization_id, actor_id, action, request_key)
sandbox_actions_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_actions_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay_private.sandbox_transfers(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_actions_pkey PRIMARY KEY (id)
sandbox_actions_request_key_check CHECK ((request_key ~ '^[a-f0-9]{64}$'::text))
CREATE INDEX sandbox_actions_by_transfer ON npay_private.sandbox_actions USING btree (transfer_id, created_at, id)
CREATE UNIQUE INDEX sandbox_actions_organization_id_actor_id_action_request_key_key ON npay_private.sandbox_actions USING btree (organization_id, actor_id, action, request_key)
CREATE UNIQUE INDEX sandbox_actions_pkey ON npay_private.sandbox_actions USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_actions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_approvals

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| instruction_id | uuid | true |  |
| checker_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| approval_key | text | true |  |

```sql
sandbox_approvals_approval_key_check CHECK ((approval_key ~ '^[a-f0-9]{64}$'::text))
sandbox_approvals_instruction_id_key UNIQUE (instruction_id)
sandbox_approvals_organization_id_agent_id_instruction_id_fkey FOREIGN KEY (organization_id, agent_id, instruction_id) REFERENCES npay_private.sandbox_instructions(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_approvals_organization_id_checker_id_approval_key_key UNIQUE (organization_id, checker_id, approval_key)
sandbox_approvals_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_approvals_pkey PRIMARY KEY (id)
CREATE UNIQUE INDEX sandbox_approvals_instruction_id_key ON npay_private.sandbox_approvals USING btree (instruction_id)
CREATE UNIQUE INDEX sandbox_approvals_organization_id_checker_id_approval_key_key ON npay_private.sandbox_approvals USING btree (organization_id, checker_id, approval_key)
CREATE UNIQUE INDEX sandbox_approvals_pkey ON npay_private.sandbox_approvals USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_approvals FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_attempts

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| actor_id | uuid | true |  |
| operation | text | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |

```sql
sandbox_attempts_operation_check CHECK ((operation = ANY (ARRAY['SUBMIT'::text, 'QUERY'::text])))
sandbox_attempts_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_attempts_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay_private.sandbox_transfers(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_attempts_organization_id_agent_id_transfer_id_id_key UNIQUE (organization_id, agent_id, transfer_id, id)
sandbox_attempts_pkey PRIMARY KEY (id)
CREATE UNIQUE INDEX sandbox_attempts_organization_id_agent_id_transfer_id_id_key ON npay_private.sandbox_attempts USING btree (organization_id, agent_id, transfer_id, id)
CREATE UNIQUE INDEX sandbox_attempts_pkey ON npay_private.sandbox_attempts USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_attempts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_backing_checks

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| attempt_id | uuid | true |  |
| actor_id | uuid | true |  |
| currency | text | true |  |
| available_minor | bigint | true |  |
| provider_time | text | true |  |
| observed_at | timestamp with time zone | true |  |
| recorded_at | timestamp with time zone | true | clock_timestamp() |
| digest | bytea | true |  |

```sql
sandbox_backing_checks_attempt_id_key UNIQUE (attempt_id)
sandbox_backing_checks_available_minor_check CHECK ((available_minor > 0))
sandbox_backing_checks_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
sandbox_backing_checks_digest_check CHECK ((octet_length(digest) = 32))
sandbox_backing_checks_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_backing_checks_organization_id_agent_id_transfer_i_fkey FOREIGN KEY (organization_id, agent_id, transfer_id, attempt_id) REFERENCES npay_private.sandbox_attempts(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
sandbox_backing_checks_pkey PRIMARY KEY (id)
sandbox_backing_checks_provider_time_check CHECK (((length(provider_time) >= 1) AND (length(provider_time) <= 64)))
sandbox_backing_checks_transfer_id_key UNIQUE (transfer_id)
CREATE UNIQUE INDEX sandbox_backing_checks_attempt_id_key ON npay_private.sandbox_backing_checks USING btree (attempt_id)
CREATE UNIQUE INDEX sandbox_backing_checks_pkey ON npay_private.sandbox_backing_checks USING btree (id)
CREATE UNIQUE INDEX sandbox_backing_checks_transfer_id_key ON npay_private.sandbox_backing_checks USING btree (transfer_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_backing_checks FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_instructions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true |  |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| member_id | text | true |  |
| maker_id | uuid | true |  |
| quote_id | uuid | true |  |
| beneficiary_version_id | uuid | true |  |
| route | text | true |  |
| registration_no | text | true |  |
| contact_id | bigint | true |  |
| approval_ref | text | true |  |
| network | text | true |  |
| profile_digest | text | true |  |
| funding_currency | text | true |  |
| max_debit_minor | npay.positive_minor | true |  |
| payment_digest | bytea | true |  |
| input_digest | bytea | true |  |
| terms_digest | bytea | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |

```sql
sandbox_instructions_approval_ref_check CHECK ((approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'::text))
sandbox_instructions_check CHECK (((funding_currency = 'USD'::text) OR ((route = 'PHP_GCASH'::text) AND (funding_currency = 'EUR'::text))))
sandbox_instructions_contact_id_check CHECK ((contact_id > 0))
sandbox_instructions_funding_currency_fkey FOREIGN KEY (funding_currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
sandbox_instructions_input_digest_check CHECK ((octet_length(input_digest) = 32))
sandbox_instructions_network_check CHECK (((length(network) >= 1) AND (length(network) <= 64)))
sandbox_instructions_organization_id_agent_id_beneficiary__fkey FOREIGN KEY (organization_id, agent_id, beneficiary_version_id) REFERENCES npay.beneficiary_versions(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_instructions_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
sandbox_instructions_organization_id_agent_id_quote_id_fkey FOREIGN KEY (organization_id, agent_id, quote_id) REFERENCES npay.quotes(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_instructions_organization_id_maker_id_fkey FOREIGN KEY (organization_id, maker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_instructions_organization_id_member_id_fkey FOREIGN KEY (organization_id, member_id) REFERENCES npay_private.sandbox_merchants(organization_id, member_id) ON DELETE RESTRICT
sandbox_instructions_organization_id_payment_digest_key UNIQUE (organization_id, payment_digest)
sandbox_instructions_payment_digest_check CHECK ((octet_length(payment_digest) = 32))
sandbox_instructions_pkey PRIMARY KEY (id)
sandbox_instructions_profile_digest_check CHECK ((profile_digest ~ '^[a-f0-9]{64}$'::text))
sandbox_instructions_quote_id_key UNIQUE (quote_id)
sandbox_instructions_registration_no_check CHECK ((registration_no ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'::text))
sandbox_instructions_route_check CHECK ((route = ANY (ARRAY['BDT_BKASH'::text, 'PHP_GCASH'::text])))
sandbox_instructions_terms_digest_check CHECK ((octet_length(terms_digest) = 32))
CREATE UNIQUE INDEX sandbox_instructions_organization_id_agent_id_id_key ON npay_private.sandbox_instructions USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX sandbox_instructions_organization_id_payment_digest_key ON npay_private.sandbox_instructions USING btree (organization_id, payment_digest)
CREATE UNIQUE INDEX sandbox_instructions_pkey ON npay_private.sandbox_instructions USING btree (id)
CREATE UNIQUE INDEX sandbox_instructions_quote_id_key ON npay_private.sandbox_instructions USING btree (quote_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_instructions FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_merchants

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| member_id | text | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| created_by | name | true | SESSION_USER |

```sql
sandbox_merchants_member_id_check CHECK ((member_id ~ '^[1-9][0-9]{0,18}$'::text))
sandbox_merchants_member_id_key UNIQUE (member_id)
sandbox_merchants_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
sandbox_merchants_organization_id_key UNIQUE (organization_id)
sandbox_merchants_organization_id_member_id_key UNIQUE (organization_id, member_id)
sandbox_merchants_pkey PRIMARY KEY (id)
CREATE UNIQUE INDEX sandbox_merchants_member_id_key ON npay_private.sandbox_merchants USING btree (member_id)
CREATE UNIQUE INDEX sandbox_merchants_organization_id_key ON npay_private.sandbox_merchants USING btree (organization_id)
CREATE UNIQUE INDEX sandbox_merchants_organization_id_member_id_key ON npay_private.sandbox_merchants USING btree (organization_id, member_id)
CREATE UNIQUE INDEX sandbox_merchants_pkey ON npay_private.sandbox_merchants USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_merchants FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_observations

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| attempt_id | uuid | true |  |
| actor_id | uuid | true |  |
| kind | text | true |  |
| provider_status | text | false |  |
| order_no | text | false |  |
| contact_id | text | false |  |
| network | text | false |  |
| funding_currency | text | false |  |
| funding_minor | bigint | false |  |
| received_currency | text | false |  |
| received_minor | bigint | false |  |
| fee_currency | text | false |  |
| fee_minor | bigint | false |  |
| digest | bytea | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |

```sql
sandbox_observations_attempt_id_key UNIQUE (attempt_id)
sandbox_observations_digest_check CHECK ((octet_length(digest) = 32))
sandbox_observations_fee_minor_check CHECK ((fee_minor >= 0))
sandbox_observations_funding_minor_check CHECK ((funding_minor >= 0))
sandbox_observations_kind_check CHECK ((kind = ANY (ARRAY['ACCEPTED'::text, 'UNKNOWN'::text, 'NOT_SENT'::text, 'OBSERVED'::text])))
sandbox_observations_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_observations_organization_id_agent_id_transfer_id__fkey FOREIGN KEY (organization_id, agent_id, transfer_id, attempt_id) REFERENCES npay_private.sandbox_attempts(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
sandbox_observations_pkey PRIMARY KEY (id)
sandbox_observations_received_minor_check CHECK ((received_minor >= 0))
CREATE INDEX sandbox_observation_history ON npay_private.sandbox_observations USING btree (transfer_id, created_at, id)
CREATE UNIQUE INDEX sandbox_observations_attempt_id_key ON npay_private.sandbox_observations USING btree (attempt_id)
CREATE UNIQUE INDEX sandbox_observations_pkey ON npay_private.sandbox_observations USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay_private.sandbox_observations FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
```

## npay_private.sandbox_transfers

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true |  |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| actor_id | uuid | true |  |
| request_no | uuid | true | gen_random_uuid() |
| order_no | text | false |  |
| submit_key | text | true |  |
| consent_digest | bytea | true |  |
| state | text | true |  |
| version | integer | true | 1 |
| next_at | timestamp with time zone | true | clock_timestamp() |
| lease_id | uuid | false |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| applied_attempt_id | uuid | false |  |

```sql
sandbox_transfers_consent_digest_check CHECK ((octet_length(consent_digest) = 32))
sandbox_transfers_order_no_check CHECK (((length(order_no) >= 1) AND (length(order_no) <= 64)))
sandbox_transfers_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sandbox_transfers_organization_id_actor_id_submit_key_key UNIQUE (organization_id, actor_id, submit_key)
sandbox_transfers_organization_id_agent_id_id_applied_atte_fkey FOREIGN KEY (organization_id, agent_id, id, applied_attempt_id) REFERENCES npay_private.sandbox_attempts(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
sandbox_transfers_organization_id_agent_id_id_fkey FOREIGN KEY (organization_id, agent_id, id) REFERENCES npay_private.sandbox_instructions(organization_id, agent_id, id) ON DELETE RESTRICT
sandbox_transfers_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
sandbox_transfers_organization_id_order_no_key UNIQUE (organization_id, order_no)
sandbox_transfers_pkey PRIMARY KEY (id)
sandbox_transfers_request_no_key UNIQUE (request_no)
sandbox_transfers_state_check CHECK ((state = ANY (ARRAY['RESERVED'::text, 'SUBMITTING'::text, 'PROVIDER_PENDING'::text, 'OUTCOME_UNKNOWN'::text, 'COMPLETED'::text, 'REVIEW'::text, 'CANCELLED'::text])))
sandbox_transfers_submit_key_check CHECK ((submit_key ~ '^[a-f0-9]{64}$'::text))
sandbox_transfers_version_check CHECK ((version > 0))
CREATE INDEX sandbox_due ON npay_private.sandbox_transfers USING btree (organization_id, next_at, id) WHERE (state = ANY (ARRAY['RESERVED'::text, 'SUBMITTING'::text, 'PROVIDER_PENDING'::text, 'OUTCOME_UNKNOWN'::text]))
CREATE UNIQUE INDEX sandbox_transfers_organization_id_actor_id_submit_key_key ON npay_private.sandbox_transfers USING btree (organization_id, actor_id, submit_key)
CREATE UNIQUE INDEX sandbox_transfers_organization_id_agent_id_id_key ON npay_private.sandbox_transfers USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX sandbox_transfers_organization_id_order_no_key ON npay_private.sandbox_transfers USING btree (organization_id, order_no)
CREATE UNIQUE INDEX sandbox_transfers_pkey ON npay_private.sandbox_transfers USING btree (id)
CREATE UNIQUE INDEX sandbox_transfers_request_no_key ON npay_private.sandbox_transfers USING btree (request_no)
internal USING (true) WITH CHECK (true)
```

## npay.provider_accounts

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| account_ref | text | true |  |
| currency | text | true |  |

```sql
provider_accounts_currency_check CHECK ((currency = 'AED'::text))
provider_accounts_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
provider_accounts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
provider_accounts_organization_id_id_key UNIQUE (organization_id, id)
provider_accounts_organization_id_key UNIQUE (organization_id)
provider_accounts_pkey PRIMARY KEY (id)
CREATE INDEX fk_55f478891aec64f925b838bc5cb30cda ON npay.provider_accounts USING btree (currency)
CREATE UNIQUE INDEX provider_accounts_organization_id_id_key ON npay.provider_accounts USING btree (organization_id, id)
CREATE UNIQUE INDEX provider_accounts_organization_id_key ON npay.provider_accounts USING btree (organization_id)
CREATE UNIQUE INDEX provider_accounts_pkey ON npay.provider_accounts USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.provider_attempts

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| transfer_id | uuid | true |  |
| attempt | integer | true |  |
| operation | text | true |  |
| snapshot_id | uuid | false |  |

```sql
provider_attempts_attempt_check CHECK ((attempt > 0))
provider_attempts_check CHECK (((operation <> 'SUBMIT'::text) OR (snapshot_id IS NOT NULL)))
provider_attempts_digest_check CHECK ((octet_length(digest) = 32))
provider_attempts_operation_check CHECK ((operation = ANY (ARRAY['SUBMIT'::text, 'QUERY'::text])))
provider_attempts_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
provider_attempts_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
provider_attempts_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
provider_attempts_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
provider_attempts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
provider_attempts_organization_id_id_key UNIQUE (organization_id, id)
provider_attempts_organization_id_snapshot_id_fkey FOREIGN KEY (organization_id, snapshot_id) REFERENCES npay.balance_snapshots(organization_id, id) ON DELETE RESTRICT
provider_attempts_pkey PRIMARY KEY (id)
provider_attempts_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
provider_attempts_transfer_id_attempt_key UNIQUE (transfer_id, attempt)
CREATE INDEX fk_7340a5cc93546ed83562e011b86f0790 ON npay.provider_attempts USING btree (organization_id, snapshot_id)
CREATE INDEX fk_81d870f6bfc33165244bcbd5589b7253 ON npay.provider_attempts USING btree (organization_id, actor_id)
CREATE INDEX fk_a551552a65b8bc0f6161aa7fea9f3fe6 ON npay.provider_attempts USING btree (organization_id, agent_id, transfer_id)
CREATE UNIQUE INDEX provider_attempts_organization_id_agent_id_id_key ON npay.provider_attempts USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX provider_attempts_organization_id_id_key ON npay.provider_attempts USING btree (organization_id, id)
CREATE UNIQUE INDEX provider_attempts_pkey ON npay.provider_attempts USING btree (id)
CREATE UNIQUE INDEX provider_attempts_transfer_id_attempt_key ON npay.provider_attempts USING btree (transfer_id, attempt)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.provider_attempts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.provider_capabilities

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| provider_id | uuid | true |  |
| route | text | true |  |
| approved_at | timestamp with time zone | true |  |
| revision | integer | true |  |

```sql
provider_capabilities_digest_check CHECK ((octet_length(digest) = 32))
provider_capabilities_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
provider_capabilities_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
provider_capabilities_organization_id_id_key UNIQUE (organization_id, id)
provider_capabilities_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
provider_capabilities_pkey PRIMARY KEY (id)
provider_capabilities_provider_id_route_revision_key UNIQUE (provider_id, route, revision)
provider_capabilities_revision_check CHECK ((revision > 0))
provider_capabilities_route_check CHECK ((route = ANY (ARRAY['BDT_BKASH'::text, 'PHP_GCASH'::text])))
provider_capabilities_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_9b0f1d62c555cd046f8d391e397dff86 ON npay.provider_capabilities USING btree (organization_id, provider_id)
CREATE INDEX fk_baa9ec3a4c748dbd34fe3534bbf37d7a ON npay.provider_capabilities USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX provider_capabilities_organization_id_id_key ON npay.provider_capabilities USING btree (organization_id, id)
CREATE UNIQUE INDEX provider_capabilities_pkey ON npay.provider_capabilities USING btree (id)
CREATE UNIQUE INDEX provider_capabilities_provider_id_route_revision_key ON npay.provider_capabilities USING btree (provider_id, route, revision)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.provider_capabilities FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.provider_evidence

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| provider_id | uuid | true |  |
| event_ref | text | true |  |
| outcome | text | true |  |
| currency | text | true |  |
| amount_minor | bigint | true |  |
| verified | boolean | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |

```sql
provider_evidence_amount_minor_check CHECK ((amount_minor >= 0))
provider_evidence_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
provider_evidence_digest_check CHECK ((octet_length(digest) = 32))
provider_evidence_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
provider_evidence_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
provider_evidence_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
provider_evidence_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
provider_evidence_organization_id_agent_id_transfer_id_id_key UNIQUE (organization_id, agent_id, transfer_id, id)
provider_evidence_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
provider_evidence_organization_id_id_key UNIQUE (organization_id, id)
provider_evidence_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
provider_evidence_outcome_check CHECK ((outcome = ANY (ARRAY['ACCEPTED'::text, 'UNKNOWN'::text, 'PAID'::text, 'NO_DEBIT'::text, 'RETURN_CLEARED'::text, 'REFUND_CLEARED'::text])))
provider_evidence_pkey PRIMARY KEY (id)
provider_evidence_provider_id_event_ref_key UNIQUE (provider_id, event_ref)
CREATE INDEX fk_2600ee0ecc22a00f463f6b34df12c34c ON npay.provider_evidence USING btree (organization_id, provider_id)
CREATE INDEX fk_92cb33ba45ac0bc3bf8fd948d41a0234 ON npay.provider_evidence USING btree (currency)
CREATE INDEX fk_ffa338efdf0bc3b25158b23a61546b42 ON npay.provider_evidence USING btree (organization_id, actor_id)
CREATE INDEX provider_orders_by_reference ON npay.provider_evidence USING btree (provider_id, transfer_id, created_at, id)
CREATE UNIQUE INDEX provider_evidence_organization_id_agent_id_id_key ON npay.provider_evidence USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX provider_evidence_organization_id_agent_id_transfer_id_id_key ON npay.provider_evidence USING btree (organization_id, agent_id, transfer_id, id)
CREATE UNIQUE INDEX provider_evidence_organization_id_id_key ON npay.provider_evidence USING btree (organization_id, id)
CREATE UNIQUE INDEX provider_evidence_pkey ON npay.provider_evidence USING btree (id)
CREATE UNIQUE INDEX provider_evidence_provider_id_event_ref_key ON npay.provider_evidence USING btree (provider_id, event_ref)
CREATE TRIGGER enqueue AFTER INSERT ON npay.provider_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.enqueue_observation()
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.provider_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.provider_statements

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| provider_id | uuid | true |  |
| statement_ref | text | true |  |
| currency | text | true |  |
| amount_minor | npay.positive_minor | true |  |
| booked_at | timestamp with time zone | true |  |
| direction | text | true |  |

```sql
provider_statements_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
provider_statements_digest_check CHECK ((octet_length(digest) = 32))
provider_statements_direction_check CHECK ((direction = ANY (ARRAY['CREDIT'::text, 'DEBIT'::text])))
provider_statements_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
provider_statements_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
provider_statements_organization_id_id_key UNIQUE (organization_id, id)
provider_statements_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
provider_statements_pkey PRIMARY KEY (id)
provider_statements_provider_id_statement_ref_key UNIQUE (provider_id, statement_ref)
provider_statements_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_070fd6d5f3277cf12a40a854f93070b2 ON npay.provider_statements USING btree (organization_id, actor_id)
CREATE INDEX fk_0f71e6fd84deb2f1ca3f9a9c452aeb08 ON npay.provider_statements USING btree (currency)
CREATE INDEX fk_aeded291d9d5d550cae608cfdcf9070c ON npay.provider_statements USING btree (organization_id, provider_id)
CREATE UNIQUE INDEX provider_statements_organization_id_id_key ON npay.provider_statements USING btree (organization_id, id)
CREATE UNIQUE INDEX provider_statements_pkey ON npay.provider_statements USING btree (id)
CREATE UNIQUE INDEX provider_statements_provider_id_statement_ref_key ON npay.provider_statements USING btree (provider_id, statement_ref)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.provider_statements FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.quotes

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| customer_id | uuid | true |  |
| case_id | uuid | true |  |
| beneficiary_id | uuid | true |  |
| beneficiary_version | integer | true |  |
| policy_id | uuid | true |  |
| send_minor | npay.positive_minor | true |  |
| fee_minor | bigint | true |  |
| total_minor | npay.positive_minor | true |  |
| receive_minor | npay.positive_minor | true |  |
| target_currency | text | true |  |
| expires_at | timestamp with time zone | true |  |
| source_currency | text | true | 'AED'::text |
| provider_cost_minor | bigint | false |  |
| provider_quote_ref | text | false |  |

```sql
quotes_check CHECK ((((send_minor)::bigint + fee_minor) = (total_minor)::bigint))
quotes_fee_minor_check CHECK ((fee_minor >= 0))
quotes_organization_id_agent_id_beneficiary_id_beneficiary_fkey FOREIGN KEY (organization_id, agent_id, beneficiary_id, beneficiary_version) REFERENCES npay.beneficiary_versions(organization_id, agent_id, beneficiary_id, revision) ON DELETE RESTRICT
quotes_organization_id_agent_id_customer_id_beneficiary_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id, beneficiary_id) REFERENCES npay.beneficiaries(organization_id, agent_id, customer_id, id) ON DELETE RESTRICT
quotes_organization_id_agent_id_customer_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, customer_id, id) ON DELETE RESTRICT
quotes_organization_id_agent_id_customer_id_fkey FOREIGN KEY (organization_id, agent_id, customer_id) REFERENCES npay.customers(organization_id, agent_id, id) ON DELETE RESTRICT
quotes_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
quotes_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
quotes_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
quotes_organization_id_id_key UNIQUE (organization_id, id)
quotes_organization_id_policy_id_fkey FOREIGN KEY (organization_id, policy_id) REFERENCES npay.policies(organization_id, id) ON DELETE RESTRICT
quotes_pkey PRIMARY KEY (id)
quotes_provider_cost_minor_check CHECK (((provider_cost_minor >= 0) AND (provider_cost_minor <= '999999999999'::bigint)))
quotes_source_currency_check CHECK ((source_currency = 'AED'::text))
quotes_source_currency_fkey FOREIGN KEY (source_currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
quotes_target_currency_fkey FOREIGN KEY (target_currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
CREATE INDEX fk_47c9dc2da16dfc0f8b5175ed1123c838 ON npay.quotes USING btree (target_currency)
CREATE INDEX fk_74926abecb9853f6aebb76b47cd78520 ON npay.quotes USING btree (organization_id, agent_id, customer_id, case_id)
CREATE INDEX fk_89f17a42932b12a80f382176e8a5c610 ON npay.quotes USING btree (organization_id, agent_id, customer_id)
CREATE INDEX fk_acf705418c54967f2cbf7682d51b60b3 ON npay.quotes USING btree (organization_id, agent_id, customer_id, beneficiary_id)
CREATE INDEX fk_eb3db8658cf8c620a58f44424fdba13e ON npay.quotes USING btree (organization_id, policy_id)
CREATE INDEX fk_fa9375372a2fad8bb235e0792386a737 ON npay.quotes USING btree (organization_id, agent_id, beneficiary_id, beneficiary_version)
CREATE UNIQUE INDEX quotes_organization_id_agent_id_id_key ON npay.quotes USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX quotes_organization_id_id_key ON npay.quotes USING btree (organization_id, id)
CREATE UNIQUE INDEX quotes_pkey ON npay.quotes USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.quotes FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.receipts

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| transfer_id | uuid | true |  |
| evidence_id | uuid | true |  |
| journal_id | uuid | true |  |
| currency | text | true |  |
| amount_minor | npay.positive_minor | true |  |

```sql
receipts_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
receipts_digest_check CHECK ((octet_length(digest) = 32))
receipts_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
receipts_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
receipts_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
receipts_organization_id_agent_id_transfer_id_evidence_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
receipts_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
receipts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
receipts_organization_id_id_key UNIQUE (organization_id, id)
receipts_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
receipts_pkey PRIMARY KEY (id)
receipts_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
receipts_transfer_id_key UNIQUE (transfer_id)
CREATE INDEX fk_0488524252bc4e48da1581ca5f254545 ON npay.receipts USING btree (currency)
CREATE INDEX fk_07477d9a759ef5dc4e88f76574c5c508 ON npay.receipts USING btree (organization_id, journal_id)
CREATE INDEX fk_226dbce4933b83fa365a240d6090a53b ON npay.receipts USING btree (organization_id, agent_id, transfer_id, evidence_id)
CREATE INDEX fk_6ce930e061a5ed2adeb08616aab181d3 ON npay.receipts USING btree (organization_id, agent_id, transfer_id)
CREATE INDEX fk_ef3c12293a73cab52f336deca8a08ef4 ON npay.receipts USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX receipts_organization_id_agent_id_id_key ON npay.receipts USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX receipts_organization_id_id_key ON npay.receipts USING btree (organization_id, id)
CREATE UNIQUE INDEX receipts_pkey ON npay.receipts USING btree (id)
CREATE UNIQUE INDEX receipts_transfer_id_key ON npay.receipts USING btree (transfer_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.receipts FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.reconciliation_items

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| transfer_id | uuid | false |  |
| provider_id | uuid | true |  |
| reason | text | true |  |
| resolved_at | timestamp with time zone | false |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| run_id | uuid | false |  |

```sql
reconciliation_items_digest_check CHECK ((octet_length(digest) = 32))
reconciliation_items_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
reconciliation_items_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
reconciliation_items_organization_id_id_key UNIQUE (organization_id, id)
reconciliation_items_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
reconciliation_items_organization_id_run_id_fkey FOREIGN KEY (organization_id, run_id) REFERENCES npay.reconciliation_runs(organization_id, id) ON DELETE RESTRICT
reconciliation_items_organization_id_transfer_id_fkey FOREIGN KEY (organization_id, transfer_id) REFERENCES npay.transfers(organization_id, id) ON DELETE RESTRICT
reconciliation_items_pkey PRIMARY KEY (id)
CREATE INDEX fk_1814fc865964e0cdad764c04b2e4daa2 ON npay.reconciliation_items USING btree (organization_id, provider_id)
CREATE INDEX fk_44867cb1780388d95c18e937dfd136bd ON npay.reconciliation_items USING btree (organization_id, run_id)
CREATE INDEX fk_657399d0115d4bce44f3c1e696e16e3b ON npay.reconciliation_items USING btree (organization_id, transfer_id)
CREATE INDEX fk_e49bf7419834a8b9cd2271f228389e86 ON npay.reconciliation_items USING btree (organization_id, actor_id)
CREATE INDEX open_breaks ON npay.reconciliation_items USING btree (organization_id, created_at, id) WHERE (resolved_at IS NULL)
CREATE UNIQUE INDEX reconciliation_items_organization_id_id_key ON npay.reconciliation_items USING btree (organization_id, id)
CREATE UNIQUE INDEX reconciliation_items_pkey ON npay.reconciliation_items USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.reconciliation_runs

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| version | integer | true | 1 |
| provider_id | uuid | true |  |
| cutoff | timestamp with time zone | true |  |
| completed_at | timestamp with time zone | false |  |
| status | text | true |  |

```sql
reconciliation_runs_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
reconciliation_runs_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
reconciliation_runs_organization_id_id_key UNIQUE (organization_id, id)
reconciliation_runs_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
reconciliation_runs_pkey PRIMARY KEY (id)
reconciliation_runs_status_check CHECK ((status = ANY (ARRAY['OPEN'::text, 'MATCHED'::text, 'BREAKS'::text])))
reconciliation_runs_version_check CHECK ((version > 0))
CREATE INDEX fk_72f86676ac05cdbb6103f95905bf4a25 ON npay.reconciliation_runs USING btree (organization_id, actor_id)
CREATE INDEX fk_e2c86b2545078e8fdd8beb97425f28d0 ON npay.reconciliation_runs USING btree (organization_id, provider_id)
CREATE UNIQUE INDEX reconciliation_runs_organization_id_id_key ON npay.reconciliation_runs USING btree (organization_id, id)
CREATE UNIQUE INDEX reconciliation_runs_pkey ON npay.reconciliation_runs USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.reservations

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_worker=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| journal_id | uuid | true |  |
| final_journal_id | uuid | false |  |
| amount_minor | npay.positive_minor | true |  |
| version | integer | true | 1 |

```sql
reservations_final_journal_id_key UNIQUE (final_journal_id)
reservations_journal_id_key UNIQUE (journal_id)
reservations_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
reservations_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
reservations_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
reservations_organization_id_final_journal_id_fkey FOREIGN KEY (organization_id, final_journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
reservations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
reservations_organization_id_id_key UNIQUE (organization_id, id)
reservations_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
reservations_pkey PRIMARY KEY (id)
reservations_transfer_id_key UNIQUE (transfer_id)
reservations_version_check CHECK ((version > 0))
CREATE INDEX fk_522af68fa039ae6a72a22843a74c5bb4 ON npay.reservations USING btree (organization_id, agent_id, transfer_id)
CREATE INDEX fk_53378d67b056a07a1413f9fa950fe774 ON npay.reservations USING btree (organization_id, final_journal_id)
CREATE INDEX fk_a2048bb0918e1327b168dc9ea9c06f7a ON npay.reservations USING btree (organization_id, journal_id)
CREATE UNIQUE INDEX reservations_final_journal_id_key ON npay.reservations USING btree (final_journal_id)
CREATE UNIQUE INDEX reservations_journal_id_key ON npay.reservations USING btree (journal_id)
CREATE UNIQUE INDEX reservations_organization_id_agent_id_id_key ON npay.reservations USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX reservations_organization_id_id_key ON npay.reservations USING btree (organization_id, id)
CREATE UNIQUE INDEX reservations_pkey ON npay.reservations USING btree (id)
CREATE UNIQUE INDEX reservations_transfer_id_key ON npay.reservations USING btree (transfer_id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.risk_assessments

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| case_id | uuid | true |  |
| policy_version | integer | true |  |
| risk_class | text | true |  |

```sql
risk_assessments_digest_check CHECK ((octet_length(digest) = 32))
risk_assessments_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
risk_assessments_organization_id_agent_id_case_id_fkey FOREIGN KEY (organization_id, agent_id, case_id) REFERENCES npay.kyc_cases(organization_id, agent_id, id) ON DELETE RESTRICT
risk_assessments_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
risk_assessments_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
risk_assessments_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
risk_assessments_organization_id_id_key UNIQUE (organization_id, id)
risk_assessments_pkey PRIMARY KEY (id)
risk_assessments_risk_class_check CHECK ((risk_class = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text])))
risk_assessments_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_92686f39da8ded205f5253504bef209b ON npay.risk_assessments USING btree (organization_id, agent_id, case_id)
CREATE INDEX fk_98025f8527d733c7596ef7e928462066 ON npay.risk_assessments USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX risk_assessments_organization_id_agent_id_id_key ON npay.risk_assessments USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX risk_assessments_organization_id_id_key ON npay.risk_assessments USING btree (organization_id, id)
CREATE UNIQUE INDEX risk_assessments_pkey ON npay.risk_assessments USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.risk_assessments FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.sessions

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| principal_id | uuid | true |  |
| token_digest | bytea | true |  |
| mfa_at | timestamp with time zone | true |  |
| expires_at | timestamp with time zone | true |  |
| revoked_at | timestamp with time zone | false |  |
| issuer | text | true | 'LOCAL_MOCK'::text |

```sql
sessions_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
sessions_organization_id_id_key UNIQUE (organization_id, id)
sessions_organization_id_principal_id_fkey FOREIGN KEY (organization_id, principal_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
sessions_pkey PRIMARY KEY (id)
sessions_token_digest_key UNIQUE (token_digest)
CREATE INDEX fk_6d0330175d03c8990f229b06860a0422 ON npay.sessions USING btree (organization_id, principal_id)
CREATE UNIQUE INDEX sessions_organization_id_id_key ON npay.sessions USING btree (organization_id, id)
CREATE UNIQUE INDEX sessions_pkey ON npay.sessions USING btree (id)
CREATE UNIQUE INDEX sessions_token_digest_key ON npay.sessions USING btree (token_digest)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.settlement_batches

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| reference | text | true |  |
| checker_id | uuid | true |  |
| settled_at | timestamp with time zone | true |  |

```sql
settlement_batches_check CHECK ((actor_id <> checker_id))
settlement_batches_digest_check CHECK ((octet_length(digest) = 32))
settlement_batches_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlement_batches_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlement_batches_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
settlement_batches_organization_id_id_key UNIQUE (organization_id, id)
settlement_batches_organization_id_reference_key UNIQUE (organization_id, reference)
settlement_batches_pkey PRIMARY KEY (id)
settlement_batches_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_426aec3ae5e667610d4d577c856dc8ea ON npay.settlement_batches USING btree (organization_id, actor_id)
CREATE INDEX fk_b03bc7295691cd453d7302df83fab37a ON npay.settlement_batches USING btree (organization_id, checker_id)
CREATE UNIQUE INDEX settlement_batches_organization_id_id_key ON npay.settlement_batches USING btree (organization_id, id)
CREATE UNIQUE INDEX settlement_batches_organization_id_reference_key ON npay.settlement_batches USING btree (organization_id, reference)
CREATE UNIQUE INDEX settlement_batches_pkey ON npay.settlement_batches USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.settlement_batches FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.settlement_mappings

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| quote_id | uuid | true |  |
| provider_id | uuid | true |  |
| checker_id | uuid | true |  |
| currency | text | true |  |
| expected_debit_minor | npay.positive_minor | true |  |
| approved_at | timestamp with time zone | true |  |

```sql
settlement_mappings_check CHECK ((actor_id <> checker_id))
settlement_mappings_currency_fkey FOREIGN KEY (currency) REFERENCES npay.currencies(code) ON DELETE RESTRICT
settlement_mappings_digest_check CHECK ((octet_length(digest) = 32))
settlement_mappings_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlement_mappings_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlement_mappings_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
settlement_mappings_organization_id_id_key UNIQUE (organization_id, id)
settlement_mappings_organization_id_provider_id_fkey FOREIGN KEY (organization_id, provider_id) REFERENCES npay.provider_accounts(organization_id, id) ON DELETE RESTRICT
settlement_mappings_organization_id_quote_id_fkey FOREIGN KEY (organization_id, quote_id) REFERENCES npay.quotes(organization_id, id) ON DELETE RESTRICT
settlement_mappings_pkey PRIMARY KEY (id)
settlement_mappings_quote_id_key UNIQUE (quote_id)
settlement_mappings_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_05794500107446f4e7e9c1dd9d230fc6 ON npay.settlement_mappings USING btree (organization_id, provider_id)
CREATE INDEX fk_18e8272e90721ac938aaec2084d4180d ON npay.settlement_mappings USING btree (organization_id, actor_id)
CREATE INDEX fk_3a1a54bdb59ea7f80076aaa4bc47cd11 ON npay.settlement_mappings USING btree (organization_id, quote_id)
CREATE INDEX fk_c5c02919bb130a86a232d2443f03556e ON npay.settlement_mappings USING btree (currency)
CREATE INDEX fk_d048f4d6e5f9f48e43ec9f9479031509 ON npay.settlement_mappings USING btree (organization_id, checker_id)
CREATE UNIQUE INDEX settlement_mappings_organization_id_id_key ON npay.settlement_mappings USING btree (organization_id, id)
CREATE UNIQUE INDEX settlement_mappings_pkey ON npay.settlement_mappings USING btree (id)
CREATE UNIQUE INDEX settlement_mappings_quote_id_key ON npay.settlement_mappings USING btree (quote_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.settlement_mappings FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.settlement_postings

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_reconciler=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| journal_id | uuid | true |  |
| capacity_journal_id | uuid | false |  |
| actor_id | uuid | true |  |
| provider_evidence_id | uuid | false |  |
| statement_id | uuid | false |  |
| funding_id | uuid | false |  |

```sql
settlement_postings_capacity_journal_id_key UNIQUE (capacity_journal_id)
settlement_postings_check CHECK ((((provider_evidence_id IS NOT NULL) AND (capacity_journal_id IS NOT NULL) AND (statement_id IS NULL) AND (funding_id IS NULL)) OR ((provider_evidence_id IS NULL) AND (capacity_journal_id IS NULL) AND (statement_id IS NOT NULL) AND (funding_id IS NOT NULL))))
settlement_postings_funding_id_key UNIQUE (funding_id)
settlement_postings_journal_id_key UNIQUE (journal_id)
settlement_postings_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlement_postings_organization_id_capacity_journal_id_fkey FOREIGN KEY (organization_id, capacity_journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
settlement_postings_organization_id_funding_id_fkey FOREIGN KEY (organization_id, funding_id) REFERENCES npay.funding_evidence(organization_id, id) ON DELETE RESTRICT
settlement_postings_organization_id_journal_id_fkey FOREIGN KEY (organization_id, journal_id) REFERENCES npay.journals(organization_id, id) ON DELETE RESTRICT
settlement_postings_organization_id_provider_evidence_id_fkey FOREIGN KEY (organization_id, provider_evidence_id) REFERENCES npay.provider_evidence(organization_id, id) ON DELETE RESTRICT
settlement_postings_organization_id_statement_id_fkey FOREIGN KEY (organization_id, statement_id) REFERENCES npay.provider_statements(organization_id, id) ON DELETE RESTRICT
settlement_postings_pkey PRIMARY KEY (id)
settlement_postings_provider_evidence_id_key UNIQUE (provider_evidence_id)
settlement_postings_statement_id_key UNIQUE (statement_id)
CREATE INDEX fk_0eaa990e19625ef3fce783832719e129 ON npay.settlement_postings USING btree (organization_id, journal_id)
CREATE INDEX fk_17dde0f61c9b3f385b76de0d404470c3 ON npay.settlement_postings USING btree (organization_id, provider_evidence_id)
CREATE INDEX fk_3fbe4ac4f06b95881846c1604e22b8fb ON npay.settlement_postings USING btree (organization_id, actor_id)
CREATE INDEX fk_455ea581bcd49150ee6906da34784cd6 ON npay.settlement_postings USING btree (organization_id, funding_id)
CREATE INDEX fk_6ac349c7d5e51eab574a1f96f05e6911 ON npay.settlement_postings USING btree (organization_id, statement_id)
CREATE INDEX fk_7187a7369c502aaea5e5ae350f43e6b6 ON npay.settlement_postings USING btree (organization_id, capacity_journal_id)
CREATE UNIQUE INDEX settlement_postings_capacity_journal_id_key ON npay.settlement_postings USING btree (capacity_journal_id)
CREATE UNIQUE INDEX settlement_postings_funding_id_key ON npay.settlement_postings USING btree (funding_id)
CREATE UNIQUE INDEX settlement_postings_journal_id_key ON npay.settlement_postings USING btree (journal_id)
CREATE UNIQUE INDEX settlement_postings_pkey ON npay.settlement_postings USING btree (id)
CREATE UNIQUE INDEX settlement_postings_provider_evidence_id_key ON npay.settlement_postings USING btree (provider_evidence_id)
CREATE UNIQUE INDEX settlement_postings_statement_id_key ON npay.settlement_postings USING btree (statement_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.settlement_postings FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.settlements

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| accrual_id | uuid | true |  |
| amount_minor | npay.positive_minor | true |  |
| maker_id | uuid | true |  |
| checker_id | uuid | true |  |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| batch_id | uuid | false |  |

```sql
settlements_accrual_id_key UNIQUE (accrual_id)
settlements_check CHECK ((maker_id <> checker_id))
settlements_digest_check CHECK ((octet_length(digest) = 32))
settlements_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlements_organization_id_agent_id_accrual_id_fkey FOREIGN KEY (organization_id, agent_id, accrual_id) REFERENCES npay.commission_accruals(organization_id, agent_id, id) ON DELETE RESTRICT
settlements_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
settlements_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
settlements_organization_id_batch_id_fkey FOREIGN KEY (organization_id, batch_id) REFERENCES npay.settlement_batches(organization_id, id) ON DELETE RESTRICT
settlements_organization_id_checker_id_fkey FOREIGN KEY (organization_id, checker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlements_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
settlements_organization_id_id_key UNIQUE (organization_id, id)
settlements_organization_id_maker_id_fkey FOREIGN KEY (organization_id, maker_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
settlements_pkey PRIMARY KEY (id)
CREATE INDEX fk_0fdf07e109f3c4767aa0c96202d79653 ON npay.settlements USING btree (organization_id, maker_id)
CREATE INDEX fk_4b4564e8be274510ac2c271923e73253 ON npay.settlements USING btree (organization_id, actor_id)
CREATE INDEX fk_8a337bc1f9e2b40518843cda17329c0c ON npay.settlements USING btree (organization_id, checker_id)
CREATE INDEX fk_c379e9a29f1ae022dfd07e6d4768fb90 ON npay.settlements USING btree (organization_id, batch_id)
CREATE INDEX fk_e770694442cb18f2c2451933940079e7 ON npay.settlements USING btree (organization_id, agent_id, accrual_id)
CREATE UNIQUE INDEX settlements_accrual_id_key ON npay.settlements USING btree (accrual_id)
CREATE UNIQUE INDEX settlements_organization_id_agent_id_id_key ON npay.settlements USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX settlements_organization_id_id_key ON npay.settlements USING btree (organization_id, id)
CREATE UNIQUE INDEX settlements_pkey ON npay.settlements USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.snapshot_reservations

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| snapshot_id | uuid | true |  |
| reservation_id | uuid | true |  |
| reflected_minor | npay.positive_minor | true |  |
| provider_hold_ref | text | true |  |

```sql
snapshot_reservations_digest_check CHECK ((octet_length(digest) = 32))
snapshot_reservations_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
snapshot_reservations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
snapshot_reservations_organization_id_id_key UNIQUE (organization_id, id)
snapshot_reservations_organization_id_reservation_id_fkey FOREIGN KEY (organization_id, reservation_id) REFERENCES npay.reservations(organization_id, id) ON DELETE RESTRICT
snapshot_reservations_organization_id_snapshot_id_fkey FOREIGN KEY (organization_id, snapshot_id) REFERENCES npay.balance_snapshots(organization_id, id) ON DELETE RESTRICT
snapshot_reservations_pkey PRIMARY KEY (id)
snapshot_reservations_snapshot_id_provider_hold_ref_key UNIQUE (snapshot_id, provider_hold_ref)
snapshot_reservations_snapshot_id_reservation_id_key UNIQUE (snapshot_id, reservation_id)
snapshot_reservations_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
CREATE INDEX fk_62f82e3fd82cba26f182ee5d79cb401d ON npay.snapshot_reservations USING btree (organization_id, reservation_id)
CREATE INDEX fk_7f311f4dd838f550c8676f9a9cf1162d ON npay.snapshot_reservations USING btree (organization_id, snapshot_id)
CREATE INDEX fk_a47fa1ae7ed8749f01997107ba6adccc ON npay.snapshot_reservations USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX snapshot_reservations_organization_id_id_key ON npay.snapshot_reservations USING btree (organization_id, id)
CREATE UNIQUE INDEX snapshot_reservations_pkey ON npay.snapshot_reservations USING btree (id)
CREATE UNIQUE INDEX snapshot_reservations_snapshot_id_provider_hold_ref_key ON npay.snapshot_reservations USING btree (snapshot_id, provider_hold_ref)
CREATE UNIQUE INDEX snapshot_reservations_snapshot_id_reservation_id_key ON npay.snapshot_reservations USING btree (snapshot_id, reservation_id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.snapshot_reservations FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, NULL::uuid)) WITH CHECK (npay_private.visible(organization_id, NULL::uuid))
```

## npay.topup_requests

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| amount_minor | npay.positive_minor | true |  |
| actor_id | uuid | true |  |
| status | text | true |  |
| version | integer | true | 1 |

```sql
topup_requests_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
topup_requests_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
topup_requests_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
topup_requests_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
topup_requests_organization_id_id_key UNIQUE (organization_id, id)
topup_requests_pkey PRIMARY KEY (id)
topup_requests_status_check CHECK ((status = ANY (ARRAY['REQUESTED'::text, 'IN_REVIEW'::text, 'APPROVED'::text, 'POSTED'::text, 'REJECTED'::text, 'CANCELLED'::text, 'POST_FAILED'::text])))
topup_requests_version_check CHECK ((version > 0))
CREATE INDEX fk_c495c023896621985fbf9424675e229e ON npay.topup_requests USING btree (organization_id, actor_id)
CREATE INDEX pending_topup ON npay.topup_requests USING btree (organization_id, agent_id, status, created_at, id)
CREATE UNIQUE INDEX topup_requests_organization_id_agent_id_id_key ON npay.topup_requests USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX topup_requests_organization_id_id_key ON npay.topup_requests USING btree (organization_id, id)
CREATE UNIQUE INDEX topup_requests_pkey ON npay.topup_requests USING btree (id)
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.transfer_events

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |
| actor_id | uuid | true |  |
| agent_id | uuid | true |  |
| source | text | true |  |
| digest | bytea | true |  |
| transfer_id | uuid | true |  |
| transfer_version | integer | true |  |
| state | text | true |  |
| correlation_id | uuid | true |  |
| provider_evidence_id | uuid | false |  |

```sql
transfer_events_digest_check CHECK ((octet_length(digest) = 32))
transfer_events_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
transfer_events_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
transfer_events_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
transfer_events_organization_id_agent_id_transfer_id_fkey FOREIGN KEY (organization_id, agent_id, transfer_id) REFERENCES npay.transfers(organization_id, agent_id, id) ON DELETE RESTRICT
transfer_events_organization_id_agent_id_transfer_id_provi_fkey FOREIGN KEY (organization_id, agent_id, transfer_id, provider_evidence_id) REFERENCES npay.provider_evidence(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
transfer_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
transfer_events_organization_id_id_key UNIQUE (organization_id, id)
transfer_events_pkey PRIMARY KEY (id)
transfer_events_source_check CHECK (((length(source) >= 1) AND (length(source) <= 128)))
transfer_events_transfer_id_transfer_version_key UNIQUE (transfer_id, transfer_version)
CREATE INDEX fk_414e292183a32cce627d500c976aa0e8 ON npay.transfer_events USING btree (organization_id, agent_id, transfer_id)
CREATE INDEX fk_6933f2d07bfe98ee755d32c02cf8e202 ON npay.transfer_events USING btree (organization_id, agent_id, transfer_id, provider_evidence_id)
CREATE INDEX fk_e4b079dbe7aab8fa670be0a2c4437e86 ON npay.transfer_events USING btree (organization_id, actor_id)
CREATE UNIQUE INDEX transfer_events_organization_id_agent_id_id_key ON npay.transfer_events USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX transfer_events_organization_id_id_key ON npay.transfer_events USING btree (organization_id, id)
CREATE UNIQUE INDEX transfer_events_pkey ON npay.transfer_events USING btree (id)
CREATE UNIQUE INDEX transfer_events_transfer_id_transfer_version_key ON npay.transfer_events USING btree (transfer_id, transfer_version)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.transfer_events FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.transfers

Owner `npay_owner`. FORCE RLS true. Grants `{npay_owner=arwdDxtm/npay_owner,npay_api=r/npay_owner,npay_worker=r/npay_owner}`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| created_at | timestamp with time zone | true | now() |
| agent_id | uuid | true |  |
| quote_id | uuid | true |  |
| created_by | uuid | true |  |
| provider_ref | uuid | true | gen_random_uuid() |
| status | text | true |  |
| refunded_minor | bigint | true | 0 |
| version | integer | true | 1 |

```sql
transfers_organization_id_agent_id_fkey FOREIGN KEY (organization_id, agent_id) REFERENCES npay.agents(organization_id, id) ON DELETE RESTRICT
transfers_organization_id_agent_id_id_key UNIQUE (organization_id, agent_id, id)
transfers_organization_id_agent_id_quote_id_fkey FOREIGN KEY (organization_id, agent_id, quote_id) REFERENCES npay.quotes(organization_id, agent_id, id) ON DELETE RESTRICT
transfers_organization_id_created_by_fkey FOREIGN KEY (organization_id, created_by) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
transfers_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES npay.organizations(id) ON DELETE RESTRICT
transfers_organization_id_id_key UNIQUE (organization_id, id)
transfers_pkey PRIMARY KEY (id)
transfers_provider_ref_key UNIQUE (provider_ref)
transfers_quote_id_key UNIQUE (quote_id)
transfers_refunded_minor_check CHECK ((refunded_minor >= 0))
transfers_status_check CHECK ((status = ANY (ARRAY['DRAFT'::text, 'QUOTED'::text, 'CUSTOMER_CONFIRMED'::text, 'PAYMENT_VERIFIED'::text, 'RESERVED'::text, 'SUBMITTING'::text, 'PROVIDER_PENDING'::text, 'OUTCOME_UNKNOWN'::text, 'COMPLETED'::text, 'DEFINITELY_FAILED'::text, 'EXPIRED'::text, 'CANCELLED'::text, 'RETURN_PENDING'::text, 'RETURNED'::text, 'REFUND_PENDING'::text, 'REFUNDED'::text])))
transfers_version_check CHECK ((version > 0))
CREATE INDEX fk_95dc2f0ec1eb8157db3a6a897216eb65 ON npay.transfers USING btree (organization_id, agent_id, quote_id)
CREATE INDEX fk_e398cd6f631d2d72006e70546637a4a8 ON npay.transfers USING btree (organization_id, created_by)
CREATE INDEX transfer_history ON npay.transfers USING btree (organization_id, agent_id, created_at DESC, id DESC)
CREATE UNIQUE INDEX transfers_organization_id_agent_id_id_key ON npay.transfers USING btree (organization_id, agent_id, id)
CREATE UNIQUE INDEX transfers_organization_id_id_key ON npay.transfers USING btree (organization_id, id)
CREATE UNIQUE INDEX transfers_pkey ON npay.transfers USING btree (id)
CREATE UNIQUE INDEX transfers_provider_ref_key ON npay.transfers USING btree (provider_ref)
CREATE UNIQUE INDEX transfers_quote_id_key ON npay.transfers USING btree (quote_id)
CREATE TRIGGER transfer_history AFTER INSERT OR UPDATE ON npay.transfers FOR EACH ROW EXECUTE FUNCTION npay_private.transfer_history()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## npay.transition_results

Owner `npay_owner`. FORCE RLS true. Grants `owner only`.

| Column | SQL type | Required | Default or generated expression |
|---|---|---|---|
| id | uuid | true | gen_random_uuid() |
| organization_id | uuid | true |  |
| agent_id | uuid | true |  |
| transfer_id | uuid | true |  |
| evidence_id | uuid | true |  |
| actor_id | uuid | true |  |
| expected_version | integer | true |  |
| result_state | text | true |  |
| result_version | integer | true |  |
| created_at | timestamp with time zone | true | clock_timestamp() |

```sql
transition_results_evidence_id_key UNIQUE (evidence_id)
transition_results_expected_version_check CHECK ((expected_version > 0))
transition_results_organization_id_actor_id_fkey FOREIGN KEY (organization_id, actor_id) REFERENCES npay.principals(organization_id, id) ON DELETE RESTRICT
transition_results_organization_id_agent_id_transfer_id_ev_fkey FOREIGN KEY (organization_id, agent_id, transfer_id, evidence_id) REFERENCES npay.provider_evidence(organization_id, agent_id, transfer_id, id) ON DELETE RESTRICT
transition_results_pkey PRIMARY KEY (id)
transition_results_result_version_check CHECK ((result_version > 0))
CREATE INDEX transition_result_actor ON npay.transition_results USING btree (organization_id, actor_id)
CREATE INDEX transition_result_evidence ON npay.transition_results USING btree (organization_id, agent_id, transfer_id, evidence_id)
CREATE UNIQUE INDEX transition_results_evidence_id_key ON npay.transition_results USING btree (evidence_id)
CREATE UNIQUE INDEX transition_results_pkey ON npay.transition_results USING btree (id)
CREATE TRIGGER immutable BEFORE DELETE OR UPDATE ON npay.transition_results FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()
internal USING (true) WITH CHECK (true)
scoped USING (npay_private.visible(organization_id, agent_id)) WITH CHECK (npay_private.visible(organization_id, agent_id))
```

## Functions and grants

| Function | Result | Owner | Security definer | ACL |
|---|---|---|---|---|
| `npay_private.account(uuid,text,uuid)` | uuid | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.apply_transition(uuid,integer,uuid)` | text | npay_owner | true | {npay_owner=X/npay_owner} |
| `npay_private.approve_allocation(uuid,integer)` | integer | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.approve_sandbox_instruction(uuid,text,text,text)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.arm_sandbox_submission(uuid,text,bigint,text,timestamp with time zone)` | boolean | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.authorize(uuid,uuid,text[])` | uuid | npay_owner | true | {npay_owner=X/npay_owner} |
| `npay_private.balance_check()` | trigger | npay_owner | true | {npay_owner=X/npay_owner} |
| `npay_private.bind_actor(uuid)` | void | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner,npay_auditor=X/npay_owner} |
| `npay_private.cancel_before_submission(uuid,text)` | npay.post_result | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.capture_allocation()` | trigger | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.check_local_issuer(bytea)` | void | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.claim_sandbox_transfer(text,text[],text[])` | TABLE(attempt_id uuid, transfer_id uuid, operation text, request_no uuid, order_no text, route_name text, registration_no text, contact_id text, receive_minor text, receive_currency text, funding_currency text, maximum_minor text, approval_ref text, expires_at timestamp with time zone) | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.claim_work()` | TABLE(transfer_id uuid, provider_ref uuid, operation text) | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.end_local_operator_session(bytea)` | void | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.enqueue_observation()` | trigger | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.expire_sandbox_reservations(text)` | integer | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.finalize(uuid,uuid,text)` | uuid | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.fresh_snapshot(uuid,bigint)` | uuid | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.immutable()` | trigger | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.issue_capacity(uuid,text)` | npay.post_result | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea)` | TABLE(operator_role text, expires_at timestamp with time zone) | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.local_operator_active(npay_private.local_operator_keys)` | boolean | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.local_operator_principal(bytea)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint)` | void | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.local_passkey_invite(bytea,bytea)` | TABLE(id uuid, operator_name text) | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.local_passkey_lookup(bytea,text)` | TABLE(id uuid, public_key bytea, sign_count bigint) | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.lock_org(uuid)` | void | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.manage_sandbox_transfer(uuid,text,text)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.move(uuid,uuid,uuid,text,uuid,uuid,npay.positive_minor,uuid,uuid)` | npay.post_result | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.post_allocation(uuid,text)` | npay.post_result | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.post_provider_debit(npay.transfers,npay.provider_evidence,uuid,uuid)` | uuid | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.post_settlement_opening(uuid,uuid)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.post_verified_refund(uuid,text)` | npay.post_result | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamp with time zone,text)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.principal_id()` | uuid | npay_owner | false | {npay_owner=X/npay_owner,npay_api=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner,npay_auditor=X/npay_owner} |
| `npay_private.process_observation()` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.protect_allocation_terms()` | trigger | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.read_kyc_document(uuid,text)` | TABLE(ciphertext bytea, key_version integer) | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.read_sandbox_transfer(uuid)` | TABLE(id uuid, status text, terms_digest text, route text, beneficiary_id uuid, beneficiary_version integer, registration_no text, contact_id text, approval_ref text, network text, currency text, maximum_minor text, send_minor text, fee_minor text, recipient_currency text, receive_minor text, expires_at timestamp with time zone, request_no uuid, provider_status text, actual_funding_currency text, actual_funding_minor text, actual_fee_currency text, actual_fee_minor text) | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.record_observation(uuid,text,text,text,bigint,bytea)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner} |
| `npay_private.record_sandbox_result(uuid,text,text,text,text,text,text,bigint,text,bigint,text,bigint)` | void | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
| `npay_private.release_reservation(uuid,uuid)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner} |
| `npay_private.remember(uuid,uuid,text,text,uuid,npay.post_result)` | npay.post_result | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.replay(uuid,uuid,text,text,uuid)` | npay.post_result | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.request_allocation(uuid,uuid,text,npay.positive_minor,uuid)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.request_topup(uuid,npay.positive_minor)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.reserve_transfer(uuid,text)` | npay.post_result | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.sandbox_eligible(npay.quotes,uuid)` | boolean | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.session_principal(bytea)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.settlement_account(uuid,text,text)` | uuid | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.settle_transfer(uuid,uuid)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner} |
| `npay_private.submit_sandbox_transfer(uuid,text,text,text)` | uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner} |
| `npay_private.transfer_history()` | trigger | npay_owner | false | {npay_owner=X/npay_owner} |
| `npay_private.transition_transfer(uuid,integer,uuid)` | text | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner} |
| `npay_private.visible(uuid,uuid)` | boolean | npay_owner | true | {npay_owner=X/npay_owner,npay_api=X/npay_owner,npay_worker=X/npay_owner,npay_reconciler=X/npay_owner,npay_auditor=X/npay_owner} |
| `npay_private.worker_scopes()` | SETOF uuid | npay_owner | true | {npay_owner=X/npay_owner,npay_worker=X/npay_owner} |
