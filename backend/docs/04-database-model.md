# 04 — Proposed PostgreSQL model (not a migration)

UUID primary keys; explicit foreign keys, ownership constraints and UTC timestamps. Currency amounts are exact integer minor units; ISO currency and scale recorded. Legal entity and agent ownership enforced on server and database where applicable. No unrestricted runtime owner role. No real database is created by this starter.

| Domain | Proposed tables | Key constraints / notes |
|---|---|---|
| Organization | organizations, branches | single company at launch; approved locations |
| Identity | principals, roles, permissions, role_bindings, activation_invites, session_revocations | unique IdP subject/issuer, scoped role bindings, hashed expiring invites |
| Agents | agents, agent_operators, agent_onboarding_cases, agent_limits, agent_status_events | unique agent code, named operator membership, no self approval |
| Customers | customers, customer_contacts, customer_agent_assignments, customer_consents | unique UIN, verified contact, controlled customer assignment |
| KYC | kyc_cases, kyc_documents, kyc_field_evidence, identity_verifications, kyc_decisions | case revisions, document side, encrypted references, reviewer separation |
| AML | screening_checks, risk_assessments, compliance_cases, compliance_decisions | restricted access, policy and evidence version |
| Beneficiaries | beneficiaries, beneficiary_versions | customer ownership, route, masked wallet number, immutable accepted version |
| Provider | provider_accounts, provider_capabilities, provider_balance_snapshots, provider_statements | no credentials in DB, currency and observed time, unique provider account |
| Pricing | corridors, pricing_policies, fx_quotes, commission_policies | approved version, expiry, provider evidence, exact amounts |
| Treasury | funding_evidence, agent_topup_requests, funding_requests, wallet_allocations, approval_actions | maker/checker distinct, unique allocation source, immutable source and approval history; agent request does not credit balance |
| Ledger | ledger_accounts, ledger_journals, ledger_entries, balance_projections | balanced journals per currency, unique idempotency, append-only, nonnegative spendable capacity |
| Payment | customer_payment_evidence, payment_events | verified authorized rail and independent evidence, no fabricated cash receipt |
| Transfers | transfers, transfer_events, reservations, provider_attempts, provider_orders, receipts | unique request ref, immutable quote, reservation lifecycle, no duplicate external effect |
| Commissions | commission_accruals, settlement_batches, settlement_lines | unique transfer/policy, approved disbursements and reversals |
| Reliability | idempotency_records, outbox_events, webhook_inbox, reconciliation_runs, reconciliation_items | durable event IDs, replay safety, unknown status handling |
| Audit | audit_events, access_events | immutable attributable records, no sensitive document contents |

Relationship outline: organization → agents → named operators; customer ↔ agent assignment (controlled scope); customer → KYC revisions and beneficiaries; agent → allocation ledger accounts; transfer → customer + agent + beneficiary version + quote + payment evidence + reservation + provider reference; journal → entries; each journal/event records actor and correlation ID. Customers have no application principal; agents never see customers outside authorized assignments; master administrators see only role-authorized data.

Migrations must be checksummed, tested from empty and prior versions, and exercised under least-privilege runtime roles. Use separate migration, API, worker, audit and reconciliation privileges; database policies as defense in depth. Accounting schema and actual provider contracts require review before implementation of real financial operations.
