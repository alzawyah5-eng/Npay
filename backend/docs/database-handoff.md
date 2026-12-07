# Npay database handoff

Forward migrations 014 through 016 implement the PhotonPay sandbox commands on npay_local. The database catalog includes their exact signatures, owners, grants, indexes and constraints. [Sandbox command contract](../packages/provider-photonpay/README.md#sandbox-transfer-api) · [Database dictionary](database-dictionary.md)


The dedicated Windows host endpoint is `127.0.0.1:5433/npay_local`. Docker context `desktop-linux` maps this endpoint to port 5432 in `npay-postgres`, image `postgres:17`, volume `npay-postgres-data`. PostgreSQL server, psql, pg_dump and pg_restore tested at 17.12. Node 24.22.2 with pg 8.16.3 runs the host processes. The seed creates a synthetic organization, two agents and independent principals. Funding, quote and payment fixtures carry local mock evidence. Seeded opening balances are zero. Create fresh test databases for time-sensitive scenarios. The source of deterministic fixture IDs is [dedicated.mjs](../database/seeds/dedicated.mjs).

## Operate from the repository root

```powershell
npm.cmd run db:up
npm.cmd run db:check
npm.cmd run db:status
npm.cmd run db:plan
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd run build:backend
npm.cmd run db:worker:check
npm.cmd run db:smoke -- --synthetic
npm.cmd run test:integration -- --disposable-test
npm.cmd run db:dictionary
```

Run `npm.cmd run dev:api` and `npm.cmd run dev:worker` in separate PowerShell terminals. Use `Invoke-RestMethod http://127.0.0.1:4100/v1/health` for readiness. Stop each foreground service with Ctrl+C. The smoke command owns a short-lived process on a free loopback port. The integration command builds the backend and provisions distinct source and restore databases with real restricted connections.

The existing database is already bootstrapped and seeded. On a newly provisioned, verified **empty** Npay PostgreSQL 17 instance with the same volume and port configuration, `npm.cmd run db:bootstrap` uses the existing Docker-authorized local-socket login explicitly as `npay_admin` in `npay_local`. It creates the six roles once, generates per-login private SCRAM credentials and stages the local environment. Operators must already have access to that administrative socket. Existing roles, tables or schemas stop bootstrap. The procedure preserves an existing private configuration before switching credentials. To populate a freshly migrated empty environment, run `npm.cmd run db:seed -- --synthetic` once. There is no seed on service startup.

| Variable in ignored backend/.env | Login and use |
|---|---|
| NPAY_DATABASE_URL | npay_api for authenticated API access |
| NPAY_WORKER_DATABASE_URL | npay_worker for outbox and observation processing |
| NPAY_MIGRATION_DATABASE_URL | npay_migrator for migration status and deliberate SET ROLE npay_owner |
| NPAY_MIGRATION_URL | Historical alias, must equal the migration URL if supplied |
| NPAY_RECONCILER_DATABASE_URL | npay_reconciler for evidence and scoped reconciliation |
| NPAY_AUDITOR_DATABASE_URL | npay_auditor for masked read-only reporting |

Every URL must include its login, encoded password, IPv4 loopback, explicit 5433 and the exact database. Unsafe local-mode flags, live references and mismatched targets fail validation. Keep provider and identity mode at `mock`, local environment at `local`, and live payouts, real data and agent cash collection disabled. Encryption, lookup and webhook keys stay in private backend configuration. Frontends call the API.

## Commands and transaction contract

The following names are in `npay_private`. Positional arguments below are in SQL call order. UUID values and result references travel as canonical strings. The installed signature, owner, return type and exact PostgreSQL ACL for every helper and command are in the [catalog](database-dictionary.md). The six required command queries have typed TypeScript declarations alongside the shared transaction wrapper. [Persistence](../database/persistence.mjs) · [Types](../database/persistence.d.mts)

| Command and SQL inputs | Login / current principal | Result and effect |
|---|---|---|
| post_allocation(uuid intent, text key) | API, maker or checker | post_result. Approved intent and backing determine amount and accounts. Records linked journal, resulting balance and durable notification. |
| reserve_transfer(uuid transfer, text key) | API, assigned agent | post_result. Checks quote, exact payment, consent, accepted beneficiary, verified current KYC, limits, holds and backing. Locks funds and inserts outbox. |
| transition_transfer(uuid transfer, integer expected_version, uuid evidence) | worker or reconciler service | text transfer state derived from bound verified evidence |
| settle_transfer(uuid transfer, uuid verified_evidence) | worker or reconciler service | UUID final capacity journal. Actual debit is recorded separately under an approved settlement mapping. |
| release_reservation(uuid transfer, uuid verified_failure) | worker or reconciler service | UUID final capacity journal. Requires authoritative no-debit evidence. |
| post_verified_refund(uuid adjustment, text key) | API, designated checker | post_result. Binds cleared return/refund to an independently approved adjustment, checks fee eligibility and cumulative limits. |
| cancel_before_submission(uuid transfer, text key) | API, original agent | post_result. Untouched SUBMIT job required. |
| request_topup(uuid request, positive_minor amount) | API, agent | UUID request, without posting |
| request_allocation(uuid intent, uuid agent, text kind, positive_minor amount, uuid optional_topup) | API, maker | UUID request, ALLOCATE or RECOVER |
| approve_allocation(uuid intent, integer version) | API, checker | integer next version, APPROVED |
| issue_capacity(uuid funding, text key) | API, checker | post_result. Unique verified funding, independent maker and fresh backing required. |
| post_settlement_opening(uuid funding, uuid statement) | API, checker | UUID settlement journal. Unique independently evidenced provider cash opening. |
| claim_work() | worker service | zero or one row of transfer_id, provider_ref and operation. Commit before any external I/O. |
| record_observation(uuid provider_ref, text event_ref, text outcome, text currency, bigint amount_minor, bytea digest) | worker or reconciler service | UUID of the bound mock observation. Same event and content replay. |
| process_observation() | worker service | UUID processed inbox item or NULL. Conflicting verified outcomes open reconciliation and freeze the organization. |
| read_kyc_document(uuid document, text purpose) | API, compliance | cipher bytes and integer key version, with mandatory access audit |
| bind_actor(uuid authenticated_principal) | scoped runtime login | sets transaction-local membership context |
| session_principal(bytea token_digest) / worker_scopes() | API / worker respectively | authenticated principal UUID / service principal UUIDs |

`post_result` has fields `journal_id uuid` and `balance_minor bigint`. For allocation, the caller supplies the allocation reference and receives its journal and destination balance. An allocation notification links both IDs, and the journal identifies the subject. API money example `{"currency":"AED","amountMinor":"100000"}`. A date is `"1990-01-01"`; an event instant is `"2026-11-30T09:00:00.000Z"`; a reference is `"11111111-2222-4333-8444-555555555555"`. Do not convert financial PostgreSQL strings to JS Number. Rates use NUMERIC(24,10); the synthetic policy rounds destination minor units once with PostgreSQL exact numeric round. Commission factors are NUMERIC(8,7); positive accruals and proportional reversals truncate to minor units.

The server opens one local transaction on one checked-out connection, authenticates or resolves the principal, binds it, runs a command, then commits or rolls back and releases the connection. The SQL authorization check locks the current principal, then acquires the organization lock. Each posting re-reads its mutable target under that lock, reads immutable backing or evidence, locks its accounts in UUID order, writes journal/entries, updates projections and state, and persists audit, applicable outbox and result before commit. The organization lock serializes cooperating commands across both books. An idempotent posting looks up its durable result under that lock before writing. Keys are scoped by organization and actor; command kind and bound intent UUID identify the approved payload. A trigger protects allocation economics and approved checker identity. transition_results stores the original observation result and version for replay. External-payout queries use the existing provider request UUID.

| SQLSTATE | Caller action |
|---|---|
| 40001, 40P01 | Wrapper retries the entire local transaction up to three attempts with bounded backoff and the same input |
| 23505 | Conflicting command key, provider event or already consumed source. Replay only the original exact intent. |
| 23514, 23503, 22003, 22023 | Reject violated business rule, ownership, numeric bound or invalid argument |
| 42501 | Deny authorization or direct DML |
| P0002 | Required visible record or authoritative evidence unavailable |
| 55000 | Attempted mutation of immutable history |
| 55P03, 57014, connection loss | Report unavailable or unresolved. Read durable result before retrying. Never submit a fresh provider order on ambiguous delivery. |

Rows for funding, payment, consent, quotes and evidence are restricted. The API must authenticate before binding context. A caller who compromises a database credential can set custom session variables; the runtime boundary is the authenticated backend, with no database endpoint available to clients. An administrator, superuser, or an authorized migrator acting as the non-login owner is inside the database trust boundary. Default PUBLIC function execution is revoked. Definers use fixed pg_catalog, pg_temp paths and qualified application objects. Auditors get a masked scoped transfer view, currency/country references and migration metadata. Encryption happens outside PostgreSQL with versioned key references and keyed versioned lookup digests.

## Accounting and reconciliation

CAPACITY debits treasury, agent available, agent reserved or consumed and credits the source or another debit-normal capacity account. Verified issuance debits treasury and credits CAPACITY_SOURCE. Allocation debits agent available and credits treasury. Recovery reverses that direction using available funds. Reservation debits agent reserved and credits agent available. Confirmed payout debits consumed and credits reserved. Definitive failure reverses the reservation. A verified return/refund credits consumed and debits available, linked to the original journal.

SETTLEMENT records an independently verified opening as debit PROVIDER_CASH, credit OPENING_EQUITY. The supported synthetic same-currency payout mapping debits PAYOUT_EXPENSE and credits PROVIDER_CASH. Cleared returns reverse the applicable expense. A linked record carries actual provider evidence and identifies the related capacity journal. The synthetic accounting policy explicitly supports AED debit equal to the reserved amount. Foreign actual currency, an unapproved debit or an unsupported conversion requires reconciliation. No production conversion or FX-bridge policy has been approved. A future FX posting requires explicitly linked, independently balanced currency legs and approved bridge accounts.

Backing uses the latest provider observation with a five-minute freshness limit. The cutoff watermark must equal net posted consumption as of the snapshot. A snapshot can map a provider-held commitment once to its internal reservation, capped at the reserved amount. The calculation compares issued spendable capacity with observed availability plus already reflected eligible holds less unreflected net consumption. Snapshot and funding digests and the exact backing snapshot ID are durable. A return of capacity never creates a second issuance. Observation order, reconciliation exceptions and internal allocation do not establish external customer payment.

## Model mapping

The physical objects and full primary, foreign, check, unique, index and policy definitions are in the [generated data dictionary and ERD](database-dictionary.md). Names in this table refer to schema `npay` unless qualified.

| Proposed model area | Physical representation |
|---|---|
| Organization and identity | organizations, branches, principals, activation_invites, sessions. principals.role and organization_id/agent_id bind one business role per named principal. PostgreSQL operational roles, reviewed function ACLs and authorize implement permission sets. sessions.revoked_at records revocation. Customers have no principal. |
| Agent onboarding, operators and limits | agents.status/version, onboarding_evidence, agent_status_events, agent-linked principals and agents.limit_minor |
| Customer contacts and assignment | customers, customer_contacts, customers.agent_id with scoped FKs, consents bound to a quote |
| KYC and AML | kyc_cases, kyc_documents, kyc_field_evidence, identity_checks by GOVERNMENT/AML/OCR_REVIEW, kyc_decisions, risk_assessments, compliance_cases and compliance_decisions |
| Beneficiaries and providers | beneficiaries, beneficiary_versions, provider_accounts, provider_capabilities, balance_snapshots, provider_statements, snapshot_reservations |
| Pricing | policies.route selects the two supported corridors; policies stores versioned fee, rate, limit and commission factor. quotes binds the accepted terms. |
| Treasury | funding_evidence is verified funding input. topup_requests and allocations model requests and posted allocation/recovery intents. approval_actions records review. |
| Ledger | ledger_accounts includes the versioned balance projection, journals, entries, settlement_mappings, settlement_postings |
| Payment and transfers | payment_evidence, payment_events, transfers, transfer_events, reservations, provider_attempts, receipts. transfers.provider_ref identifies the provider order, provider_evidence links its provider account and observation. |
| Commission | commission_accruals, settlement_batches, settlements as disbursement lines. The payout command creates accrual only. Finance disbursement ingestion is a separate integration. |
| Reliability | command_results, outbox, allocation_notifications, npay_private.observation_inbox, reconciliation_runs, reconciliation_items, holds |
| Evidence and audit | audit_events, access_events, npay_private.integration_payloads. Retention date and legal hold metadata preserve records pending approved retention policy. |

## Migrations, backups and release boundary

Migrations 001–003 remain in their original directory as historical public-schema aggregate migrations. The target inventory was empty. The dedicated series starts at 004 and is recorded in npay_meta.schema_migrations. The runner verifies exact SQL bytes, supported major, contiguous history and inventory, then serializes migration runners on a checked-out connection with a database-scoped transaction advisory lock. All pending migrations and their registry writes share one bounded transaction. A failure rolls back that batch. Only transactional manifests are implemented. An online concurrent index build would require a separate reviewed mode with recovery checks. Do not regenerate a manifest to approve an existing discrepancy. Apply forward corrections. [Manifest](../database/dedicated/manifest.json)

```powershell
npm.cmd run db:backup
$archive = (Get-ChildItem backend/private/backups/npay_local-*.gcm | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
$restoreTarget = 'npay_test_restore_' + [guid]::NewGuid().ToString('N').Substring(0,16)
npm.cmd run db:restore -- $archive $restoreTarget --disposable-test
```

The custom-format archive and verification fingerprint share an exported repeatable-read snapshot. AES-256-GCM protects the archive in the ignored private backup directory. Restore authenticates it, creates a fresh disposable database with separate bootstrap privileges, runs pg_restore in one transaction and compares catalog definitions, grants, row counts, migrations and projections. Restore onto an existing name fails before modifying it. Keep the encryption key recoverable separately and restrict filesystem access. Integration runs now automatically drop only their own source/restore databases after closing pools, including handled failures; busy or recovery-dependent databases are retained and reported. Encrypted archives remain retained. Standalone restore databases remain until operator-authorized disposal. Abrupt termination can leave test databases requiring an audit. Logical dumps omit cluster roles. Production requires an approved access/retention schedule, separate key custody and tested physical base backups with WAL archiving and PITR.

The dedicated controller now exposes 21 scoped operations that use the installed commands and read grants. The compiled worker processes committed observations. A disposable HTTP rehearsal exercises both prepared routes and unknown-outcome recovery. New onboarding, session issuance, KYC, quote, consent, payment and transfer-intent creation still lack runtime commands. The historical aggregate HTTP/browser totals apply only to that earlier implementation. [Current backend matrix, test report and runbook](backend-command-handoff.md)

Technical references for the tested major are [numeric types](https://www.postgresql.org/docs/17/datatype-numeric.html), [CREATE INDEX](https://www.postgresql.org/docs/17/sql-createindex.html), [transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html), [row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html), [function security](https://www.postgresql.org/docs/17/sql-createfunction.html) and [backup and restore](https://www.postgresql.org/docs/17/backup.html).
