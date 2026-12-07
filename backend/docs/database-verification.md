# Dedicated database verification

Verified on 30 November 2026 in the independent Npay workspace. The retained database is `npay_local` on Windows loopback port 5433, served by `npay-postgres` on internal port 5432 in Docker context `desktop-linux` with volume `npay-postgres-data`. The existing container was restarted with authorization. PostgreSQL server 17.12 (Debian 17.12-1.pgdg13+1), psql 17.12, pg_dump 17.12, pg_restore 17.12, Node v24.22.2, npm 11.19.1, pg 8.16.3. No server upgrade was required.

## Results

| Verification | Observed result |
|---|---|
| Retained migration | 004–012 applied to empty inventory, 013 applied forward to the populated synthetic database, repeat applied zero, verify reported zero pending |
| Runtime credentials | npay_api, npay_worker, npay_reconciler and npay_auditor verified under their own logins, with restricted ownership, grants and RLS. npay_migrator verified separately. npay_owner is non-login. |
| Scope | 63 tables and one masked view across npay, npay_private and npay_meta |
| Current integration suite | 35 named checks passed in npay_test_9f390d357a99435b, restored to npay_test_9f390d357a99435b_r |
| Domain suite | 32 passed, zero failed or skipped |
| API and worker | Built NestJS API returned ready; unauthenticated wallet access returned 401. Authenticated agent wallet returned exact strings. Compiled worker used its service principal. A rolled-back top-up in npay_local left zero rows for its request UUID. |
| Tooling | Backend build, backend/dashboard typechecks, JavaScript lint and contract check passed. Contract artifact validation covered 35 commands and 25 reads. |
| Keyset plan | 2,000 additional synthetic history rows, 20 returned via transfer_history index; 0.063 ms execution in this run. Benchmark data was rolled back. |
| Retained restore | Encrypted npay_local backup restored to npay_test_handoff_4c657930. Matched 64 table/view counts, 569 catalog constraints, 38 function privilege records, migrations and 10 account projections against the exported source snapshot. |
| Populated restore | 10 journals, 20 entries, 2 reservations, 1 receipt, 1 open reconciliation item and 10 reconstructed account projections. Runtime DML denial and an existing allocation replay also passed after restore. |

## Applied SHA-256

| Sequence | Exact SQL file | SHA-256 |
|---|---|---|
| 4 | 004_relations.sql | `62d62b34d2ef9408c9b5ac03ba2d790bc1aafb3e4e53673f76e65b07dfbf2432` |
| 5 | 005_security.sql | `be1cfe5891a4c8f49be6216e533036c1914c69f38bf04a6c66661d65994aec1e` |
| 6 | 006_posting.sql | `8194f857c8274d74618ad00d7ee64f3f3cff37702a120331f3dacfa382b4ca21` |
| 7 | 007_outcomes.sql | `33ef8c48d18712fad4faf18debfc4d19c468afe4c714baacfe317f1f2bef5ef8` |
| 8 | 008_operations.sql | `31b7055fafea8dede3a3cad6d63debfa18e69e8bec5e54cf332a359d61a41802` |
| 9 | 009_lifecycle.sql | `ef5b471043d879b803f368333987e719bb43749377bdd22c5bb5e8f6adf73ac3` |
| 10 | 010_accounting.sql | `f76ce40218645960a58b9547cbc38bfe1f5815f4ab345630210eb5c697ea5b82` |
| 11 | 011_safeguards.sql | `ca9f8d1d1fa448a5a42059c905eb1d08fe8056c100142a794dab1e24a486e9ca` |
| 12 | 012_evidence.sql | `5c866853f988af402a02e0bb1204fd4121c2d7bd5642aac3eb9729d7d650ece9` |
| 13 | 013_transition_replay.sql | `23a3c846210996a9dc5842ccc1a3e424b45f645ea91da9415e13403cf55ee238` |

## Executed commands

Run from the Npay root in Windows PowerShell. The retained database already has the schema and synthetic fixtures. Fresh-only bootstrap and seed are explicitly listed for provenance.

```powershell
npm.cmd run db:up
npm.cmd run db:check
npm.cmd run db:status
npm.cmd run db:plan
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd run db:seed -- --synthetic
npm.cmd run build:backend
npm.cmd run db:worker:check
npm.cmd run db:smoke -- --synthetic
npm.cmd test
npm.cmd run test:integration -- --disposable-test
npm.cmd run typecheck
npm.cmd run lint
node backend/scripts/validation/contracts.mjs --check
npm.cmd run db:dictionary
npm.cmd run db:backup
npm.cmd run db:restore -- backend/private/backups/npay_local-1796059378418.gcm npay_test_handoff_4c657930 --disposable-test
```

The final restore command records the exact target verified during handoff. A repeat restore requires a new target name. Fresh-only bootstrap was executed via `node backend/scripts/local/bootstrap-dedicated.mjs`. The retained database has one synthetic organization and zero posted financial journals. The disposable test databases and private encrypted backups were retained.

## Named integration checks

- runner rolls back failed migration and leaves history unregistered
- two migration runners serialize; second independent run is a no-op
- history checksum and order drift rejected
- failing transactional DDL rolls back
- seed typed synthetic fixtures
- real runtime roles deny schema and financial writes
- RLS agent/customer scope and pool isolation
- restricted function grants, trusted paths, temp isolation and customer ownership
- verified funding, issuance idempotency and duplicate allocation posting
- maker checker approval persists without issuing capacity and idempotency rejects changed subjects
- cross-currency and cross-book entries are rejected
- self approval, overflow, negative and unbalanced journal denied
- reserve refuses KYC restricted
- reserve refuses front image missing
- reserve refuses back image missing
- reserve refuses payment missing
- reserve refuses consent missing
- reserve refuses quote expired
- reserve refuses backing stale
- agent denies raw KYC and compliance document read records one access event
- pre-submission cancellation restores capacity once and closes the untouched outbox
- two simultaneous transfers cannot overdraw the wallet
- pending reservation blocks unused allocation recovery
- provider-held amount counted once against its observation cutoff
- outbox claim then expired lease only queries stable provider reference
- unknown keeps reserve and no-debit release occurs once
- confirmed settlement, late observation and duplicate settlement
- verified refund once and cumulative bounds
- duplicate provider notifications replay once and conflicts retain original
- conflicting final provider observation persists, opens reconciliation and preserves financial history
- same-currency actual cash and expense have separate evidence-linked settlement journals
- keyset history plan on 2000 synthetic transfers
- compiled HTTP adapter authenticates the synthetic agent and serializes exact wallet strings
- projections reconstruct exactly
- encrypted pg_dump restore into a fresh database, grants, constraints, totals and executable command replay

## Changed project files

```text
.gitattributes
FILE-TREE.txt
README.md
backend/.env.example
backend/api/src/main.ts
backend/api/src/modules/persistence.controller.ts
backend/database/README.md
backend/database/dedicated/004_relations.sql
backend/database/dedicated/005_security.sql
backend/database/dedicated/006_posting.sql
backend/database/dedicated/007_outcomes.sql
backend/database/dedicated/008_operations.sql
backend/database/dedicated/009_lifecycle.sql
backend/database/dedicated/010_accounting.sql
backend/database/dedicated/011_safeguards.sql
backend/database/dedicated/012_evidence.sql
backend/database/dedicated/013_transition_replay.sql
backend/database/dedicated/manifest.json
backend/database/migrations.mjs
backend/database/migrations/README.md
backend/database/persistence.d.mts
backend/database/persistence.mjs
backend/database/seeds/README.md
backend/database/seeds/dedicated.mjs
backend/database/target.mjs
backend/packages/config/index.mjs
backend/scripts/local/README.md
backend/scripts/local/bootstrap-dedicated.mjs
backend/scripts/local/dedicated-backup.mjs
backend/scripts/local/dedicated-container.mjs
backend/scripts/local/dedicated-db.mjs
backend/scripts/local/dedicated-seed.mjs
backend/scripts/local/dedicated-smoke.mjs
backend/scripts/validation/db-dictionary.mjs
backend/scripts/validation/db-manifest.mjs
backend/tests/integration/README.md
backend/tests/integration/dedicated.mjs
backend/tests/integration/postgres.test.mjs
backend/tests/unit/acceptance.test.mjs
backend/worker/src/main.ts
docs/13-local-runbook.md
docs/database-dictionary.md
docs/database-handoff.md
docs/database-verification.md
package.json
```

Private runtime outputs include `backend/.env`, a preserved previous configuration, encrypted archives under `backend/private/backups/`, and the machine-readable test result under `test-results/dedicated-db.json`. No secret values are listed. The project directory had no Git metadata for a historical diff.

## Pending integrations

The runnable dedicated HTTP surface covers health, authenticated wallet reads and allocation posting. The SQL command layer and fixtures exercise the other financial flows directly. The remaining historical HTTP, dashboard and mobile workflows require normalized backend adapters. Earlier 61 HTTP assertions, two browser tests and nine aggregate-schema PostgreSQL tests were not rerun against this database. Flutter/native validation, real PhotonPay, external identity/payment services, approved cross-currency settlement, production PITR and live deployment remain outside this local verification. The previously referenced standalone implementation guide and prompt file were absent; the inline implementation request and repository documents supplied the requirements.

See the [database-to-backend contract](database-handoff.md) and [data dictionary and ERD](database-dictionary.md).
