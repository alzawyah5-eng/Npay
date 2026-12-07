# Dedicated backend handoff

Verified on 1 December 2026 with Node 24.22.2, NestJS 12.6.3, TypeScript 5.9.3, pg 8.16.3 and PostgreSQL 17.12. The dedicated database is npay_local at 127.0.0.1:5433. Forward migrations 014 through 016 add sandbox payout instructions, dispatch and recovery on top of 004 through 013. The earlier aggregate-store controller remains historical. [Database contract](database-handoff.md) · [Catalog](database-dictionary.md)

Migrations 017 and 018 add a same-machine passkey issuer for named maker, checker and agent sandbox sessions. Operator enrollment, sign-in, expiry and revocation are documented in the [local operator guide](local-operator-sign-in.md). The verification notes below for migrations 014 through 016 describe the earlier payout delivery.

## Run the local proof

Run these commands from the repository root in PowerShell with Docker Desktop running and the existing private `backend/.env` in place.

```powershell
npm.cmd run db:up
npm.cmd run db:plan
npm.cmd run db:verify
npm.cmd run build:backend
npm.cmd run db:worker:check
npm.cmd run db:smoke -- --synthetic
npm.cmd run db:test:sandbox
npm.cmd run db:reconcile
```

The E2E command starts the compiled API on an ephemeral loopback port. It provisions a new database through the existing bootstrap and seed, prepares short-lived sessions for named test principals there and runs a separate compiled worker against the committed inbox. Its signed mock callback listener exists only during the rehearsal. The test closes its pools and uses guarded disposal. The database suite independently builds and restores an encrypted logical backup into another fresh target. The existing `db:seed -- --synthetic` command is intended for a freshly migrated, empty Npay database. The retained database already has fixtures.

For interactive operation, start `npm.cmd run dev:api` and `npm.cmd run dev:worker` in separate terminals. These are foreground services. Readiness is at `http://127.0.0.1:4100/v1/health`. It checks the role and database contract. The ordinary worker processes committed observations. The worker submits approved sandbox instructions and polls by stable reference. Public callback hosting and live payout dispatch are outside this local workflow. Requests on the ordinary API need a pre-existing valid session. The current grants provide session validation only. Use db:test:sandbox for a rollback-only rehearsal on the configured local database.

## PhotonPay sandbox API

The maker prepares a quote and binds the sandbox contact, the checker attests sandbox payment, and the agent consents and submits. The worker records backing, holds a single-use dispatch permit, and recovers using the original reference. The guide lists request fields, role grants, cancellation and reconciliation. [Sandbox operations](../packages/provider-photonpay/README.md#sandbox-transfer-api)

### Local sandbox verification on 1 December 2026

Used PostgreSQL 17.12 on `127.0.0.1:5433/npay_local` with Node 24.22.2. Each new migration passed a rollback rehearsal. A repeat migration applied zero changes. All five role checks passed, including command grants and forced RLS. Two separate API connections contended on the same proposal and the waiting request recovered after rollback. The retained sandbox order and dispatch-permit counts both returned to zero.

| Executable check | Result |
|---|---|
| `npm.cmd test` | 56 unit tests passed, including missing dispatch permits and lookup after a lost acknowledgement. |
| `npm.cmd run db:test:sandbox` | 34 database assertions, two compiled API role workflows, one concurrent two-connection test and six loopback HTTP authentication checks passed. Both wallet routes used offline provider observations. |
| `npm.cmd run contracts` followed by `node backend/scripts/validation/contracts.mjs --check` | All 27 HTTP operations matched the OpenAPI, TypeScript and Dart artifacts. |
| `npm.cmd run build:backend`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run db:worker:check` | Backend compiled, both TypeScript projects checked, module boundary checks passed and the compiled worker connected. |
| `npm.cmd run photonpay -- sandbox-connection` | PhotonPay sandbox authenticated the merchant, returned its USD balance and supplied an indicative AED/USD rate. |
| `npm.cmd run photonpay -- check` | Both wallet route profiles were missing. The configuration check reports incompleteness until the merchant supplies the settings. |
| `npm.cmd run db:backup` | Authenticated the encrypted post-migration archive and streamed its complete SQL extraction with pg_restore. All 13 migration checksums and 10 ledger projections matched the backup metadata checks. No restore target was opened. |

The retained database had no active maker, checker or agent session at verification. The authenticated payout workflow requires those sessions, an eligible local beneficiary and its approved sandbox contact. A finance session must have recent MFA. Operator identity and wallet eligibility require merchant-specific input. The local test used the assigned roles directly in rolled-back SQL transactions. It also verified that the compiled HTTP service denied unauthenticated calls.

| Forward migration | SHA-256 of applied SQL |
|---|---|
| 014_sandbox_transfers.sql | `bac0ec951f3cf549af4a8544b5d1689a2a27c07484b5d916f430148f1fa2c6b5` |
| 015_sandbox_commands.sql | `7954ae3fb2e62cbfcee4a40c848b6a9949c727797ee661facbaac1397965b574` |
| 016_sandbox_recovery.sql | `533bac8b53579914001d9cf7a58440143fd8690bedf7da0128713b482a6d3cf8` |

| Change | Project files |
|---|---|
| Database commands, registry and permissions | `backend/database/dedicated/014_sandbox_transfers.sql`, `015_sandbox_commands.sql`, `016_sandbox_recovery.sql`, `manifest.json`, `backend/database/migrations.mjs`, `backend/database/target.mjs` |
| Payout API, worker and provider | `backend/api/src/modules/operations.ts`, `backend/worker/src/main.ts`, `backend/packages/provider-photonpay/client.mjs`, `dispatch.mjs` |
| Public contract | `backend/packages/contracts/dedicated.mjs`, `openapi.json`, `frontend/master-admin/src/contracts.generated.ts`, `frontend/agent-mobile/lib/core/contracts.generated.dart` |
| Commands and verification | `package.json`, `backend/scripts/local/sandbox-merchant.mjs`, `photonpay.mjs`, `dedicated-backup.mjs`, `backend/tests/unit/photonpay.test.mjs`, `sandbox-dispatch.test.mjs`, `backend/tests/integration/sandbox-retained.mjs` |
| Operation and schema documentation | `README.md`, `backend/packages/provider-photonpay/README.md`, `docs/database-handoff.md`, `docs/database-dictionary.md`, `docs/backend-command-handoff.md` |

## Historical mock walkthrough

1. The existing seed supplies a physically active synthetic agent, named operators and finance principals, an approved KYC case with two sides and independent checks, verified funding, two beneficiary revisions and two accepted, paid transfer intents. Each transfer has a distinct quote, evidence and reference. The test does not create these prerequisites through HTTP.
2. The checker records the pre-evidenced settlement opening and issues AED 2,000.00 of capacity once. The agent requests AED 1,600.00. The maker creates the allocation. The checker approves the exact agent, amount, kind and version using the review key carried with the maker's packet. Available capacity remains zero until posting.
3. Each transfer reserves AED 605.00, consisting of AED 600.00 plus AED 5.00 in synthetic fees. The BDT route pays BDT 18,000.00 via bKash and the PHP route pays PHP 9,000.00 via GCash. The local provider simulator runs outside PostgreSQL transactions. The harness explicitly calls the existing claim command; it cannot originate unseeded intents.
4. For PHP, the simulated provider accepts once and the harness withholds the result to model a timeout. Authenticated unknown evidence retains the full reservation. Once the lease expires the worker claim yields QUERY with the original reference. A successful query and signed observation allow settlement. Duplicate callbacks, a conflicting duplicate, a stale signature and a late acceptance are exercised.
5. The compiled worker consumes durable evidence after a process start. A completed receipt exposes the original amounts and masked references. Another agent cannot read it. The final agent wallet has AED 390.00 available and zero reserved. The simulated external statement has two orders and AED 790.00 remaining. The reconciler separately reconstructs each ledger book with zero projection differences. A stored provider balance is an observation with its own timestamp.

## Active public interface

All routes use `/v1`. The OpenAPI file, checked JSON examples, TypeScript request/result types and Dart record types are generated from the same schema objects used to validate requests and emitted responses. The generated Dart path list enumerates implemented commands. The historical dashboard role type is retained for source compatibility. The server resolves session membership. [OpenAPI](../packages/contracts/openapi.json) · [Schema source](../packages/contracts/dedicated.mjs)

| Module | Routes | Authority and durable effect |
|---|---|---|
| Health and membership | GET health, me | Minimal public readiness. Session digest resolution and transaction-local binding for current principal and agent. |
| Wallet | GET agent/wallet | Assigned agent’s AED available and reserved projections, observation time and decimal-string combined account revision. |
| Agent records | GET beneficiaries, commissions, agent/notifications | Assigned beneficiary references and current versions, per-transfer commission accrual/reversal amounts, and durable allocation-posted notifications. These reads omit wallet identifiers, contact addresses and provider references. |
| Requests | GET/POST agent/top-up-requests, GET treasury/top-up-requests | An agent requests capacity through request_topup. The staff read shows requests linked to allocations on which the caller is the maker or checker. |
| Treasury | GET/POST treasury/allocations, GET treasury/allocations/{id}, POST treasury/allocations/{id}/approve and /post | Reads are limited to participants. request_allocation requires a maker. approve_allocation checks the independent checker. post_allocation uses the approved intent and returns its journal and resulting balance. |
| Funding and adjustment | POST treasury/funding/{id}/issue, treasury/adjustments/{id}/post | issue_capacity or post_verified_refund requires the designated checker and existing verified evidence. Clients cannot supply accounts, journal lines or provider results. |
| Transfers | GET transfers, transfers/{id}, transfers/{id}/receipt. POST transfers/{id}/reserve and /cancel | Scoped agent reads. reserve_transfer operates on an existing paid intent. cancel_before_submission requires an untouched submission job. The document endpoint first returns a reservation acknowledgement and then a distinct completed receipt after verified payout. Each shows the status at its issue time. Read the transfer itself for the current status. |
| Worker | claim_work, record_observation, process_observation | Test orchestration explicitly claims work. The normal worker processes authenticated observations already in the inbox. SQL derives transitions, settlement or release from the evidence. The worker never resubmits a payout on a database retry. |
| Reconciliation | npm run db:reconcile | Named synthetic reconciler on a repeatable-read, read-only transaction. Shows per-book, per-currency reconstruction differences, external observation freshness and unresolved issue count. |

Agent-only read endpoints reject staff bearers. A finance command still checks the current database role and principal on an exact retry. The API accepts opaque sessions from the installed session validator. SQL session variables carry scope on one checked-out connection. The authenticated backend and restricted runtime credential remain the trust boundary. A compromised database credential could set those variables. [PostgreSQL role and command details](database-handoff.md)

### Wire examples and retries

A top-up request carries its key in the `Idempotency-Key` header and its AED amount in the body.

```json
{"amount":{"currency":"AED","amountMinor":"160000"}}
```

The maker reads their allocation by ID and passes its reviewed terms and `approvalKey` to the independent checker. The checker posts `expectedVersion`, `agentId`, `kind` and `amount` and uses that review key as `Idempotency-Key`. A changed amount, agent, kind or version invalidates the key. The review key binds the packet. The checker still needs an authenticated session. Exact approval retries return the original approved version even after posting.

For creation commands, organization, named actor, operation and key deterministically select an intent UUID. The database compares the persisted economic terms on replay. For financial postings the scoped key feeds the existing permanent command registry. The installed schema does not provide a generic, expiring HTTP response cache. A serialization failure or deadlock retries the entire local transaction, up to three attempts. A lost connection at commit requires checking the original intent or replaying its original key. A failed rollback discards that pool connection.

```json
{"error":{"code":"IDEMPOTENCY_CONFLICT","message":"This key or reference already identifies another operation.","requestId":"11111111-2222-4333-8444-555555555555","fieldErrors":[]}}
```

Lists default to 25 items, cap at 100 and sort descending by UTC creation instant and UUID, keeping PostgreSQL microseconds across cursor boundaries. Supply both `from` (inclusive) and `until` (exclusive) as UTC instants with milliseconds and Z. The page echoes these bounds and rejects cursors from a different interval. For 1 December 2026 in Asia/Dubai the bounds are `2026-11-30T20:00:00.000Z` and `2026-12-01T20:00:00.000Z`. Monetary values stay integer strings across PostgreSQL, Node and JSON. The canonical money and transfer response shapes supersede the earlier aggregate UI shapes. The existing UI login screens have no working dedicated session-issuance endpoint.

## Operational decisions

| Situation | Operator action |
|---|---|
| Suspended agent or lost login | The session validator denies an inactive operator, suspended agent, expired or revoked session. Stop new activity. Enrollment, contact recovery, session issuance and revocation commands are unavailable to the existing API login. Do not edit principal rows as an application operation. |
| Unknown payout or provider outage | Check the transfer and its existing request reference. Keep the reserve. Process only authenticated evidence. A missing order lookup cannot establish no debit. Preserve contradictory observations for reconciliation. A conflicting duplicate event ID returns HTTP 409 in the mock receiver. The installed command preserves the original and has no separate conflicting-body quarantine operation. |
| Funding mismatch or aged backing | Run db:reconcile and inspect unresolved items and observation time. A stale snapshot blocks the existing posting command. A new observation requires verified evidence. The report cannot refresh a snapshot, issue capacity or clear a hold. |
| Database recovery | Run the isolated encrypted dump/restore rehearsal. It compares history, grants, counts, constraints, ledger totals and executable replay. Keep keys and encrypted archives separately protected. Production PITR and recovery objectives require a separate rehearsal. |
| Key rotation | Stop affected synthetic receipt of evidence. Coordinate the verifier and signer, and preserve decryption keys needed by retained records and backups. The current single-key mock callback configuration does not support overlapping keys. Managed IdP and production key rotation are unverified. |

## Remaining workflow boundaries

The installed API login has no reviewed commands to onboard an agent, issue an invitation or session, register a customer, upload and review KYC, edit beneficiaries, change production pricing or create a production transfer. POST /transfers creates a sandbox reservation for a reviewed instruction. The demo starts from the existing seed and explicitly exercises the reserve command. The BFF cookie session, mobile OIDC/PKCE, refresh/reuse detection, live identity and payment rails, user-driven reports/exports, support cases, comprehensive access audit and delivery workflows are outstanding. Opaque bearer rejection does not establish OIDC conformance.

The dedicated worker can consume existing evidence. Unattended production or general local payout dispatch lacks an authorized way to recheck every execution prerequisite. The fixture's provider order book lives in the mock process for the run. The worker restart test exercises the persisted inbox and ledger. It does not establish restart durability of an external provider. No vendor signature or PhotonPay HTTP interface has been assumed. Release remains NO-GO under the existing gates. [Release gates](06-security-and-release-gates.md)

The versioned NestJS source, existing PostgreSQL handoff and official references were used to check validation boundaries. OAuth deployment requires a managed issuer and registered clients. The local synthetic session tests do not exercise those external systems. [NestJS validation](https://docs.nestjs.com/techniques/validation) · [NestJS OpenAPI](https://docs.nestjs.com/openapi/introduction) · [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html)

## Verification on 1 December 2026

| Command from the root | Result |
|---|---|
| `npm.cmd run build`, `npm.cmd run typecheck` | Backend TypeScript and the production Next.js dashboard build and typechecks passed. |
| `npm.cmd run lint` | The repository's JavaScript syntax and frontend import-boundary check passed. |
| `npm.cmd test` | 35 unit tests passed. Three cover the dedicated schema and transaction adapter. The other 32 exercise the pre-existing domain implementation and local guardrails. |
| `npm.cmd run contracts`, `node backend/scripts/validation/contracts.mjs --check` | Generated artifacts matched all 21 active endpoint schemas. |
| `flutter analyze --no-pub`, `flutter test --no-pub --reporter expanded` in `frontend/agent-mobile` | Flutter analysis reported zero issues. All three existing Flutter tests passed. |
| `npm.cmd run test:e2e -- --disposable-test` | 14 named scenarios passed on the compiled API and actual PostgreSQL roles, including both currencies, post-approval replay, request limits, ambiguity recovery and separate worker processes. The signed receiver was exercised on loopback. |
| `npm.cmd run test:integration -- --disposable-test` | 35 checks passed. Encrypted restore into `npay_test_b187b93eaf394a35_r` matched 64 table/view counts, 569 constraints, 38 function grants and 10 projections. Post-restore replay succeeded. Source and restore targets were cleaned up. |
| `npm.cmd run db:verify`, `npm.cmd run db:plan`, `npm.cmd run db:worker:check`, `npm.cmd run db:smoke -- --synthetic` | The five database logins verified, with zero pending migrations. Worker readiness and the compiled HTTP smoke check passed. The smoke top-up rolled back and a fresh transaction confirmed its absence. |
| `npm.cmd run db:reconcile` | On retained `npay_local`, seven CAPACITY and three SETTLEMENT accounts reconstructed with zero differences and zero unresolved items. The latest external balance observation was stale. |
| `node backend/scripts/validation/scan-generated-secrets.mjs` | Configured local keys, passwords and database URLs were absent from the scanned source and available dashboard static assets. This check detects known local values only. |

The historical aggregate HTTP/browser walkthrough, on-device Flutter tests, real vendor integrations and penetration testing were outside this run. The two current test commands reset their fixtures by creating and disposing of unique databases. The earlier readiness timeout and disposable cleanup failures were rerun through successful completion. No runtime credential issued DDL or inserted a ledger row directly.

## Changed files in this delivery

| Area | Files relative to the repository root |
|---|---|
| Entry points and handoff | `README.md`, `backend/README.md`, `package.json`, `docs/backend-command-handoff.md`, `docs/database-handoff.md` |
| API and database adapter | `backend/api/src/main.ts`, `backend/api/src/modules/persistence.controller.ts`, `backend/api/src/modules/operations.ts`, `backend/database/persistence.mjs` |
| Worker and synthetic evidence | `backend/worker/src/main.ts`, `backend/worker/src/jobs/observations.ts`, `backend/worker/src/jobs/mock-callback.ts` |
| Contracts and generated client inputs | `backend/packages/contracts/dedicated.mjs`, `backend/packages/contracts/openapi.json`, `backend/scripts/validation/contracts.mjs`, `frontend/master-admin/src/contracts.generated.ts`, `frontend/agent-mobile/lib/core/contracts.generated.dart` |
| Operating tools | `backend/scripts/local/reconcile.mjs`, `backend/scripts/local/dedicated-smoke.mjs`, `backend/scripts/validation/scan-generated-secrets.mjs` |
| Tests | `backend/tests/unit/dedicated-contract.test.mjs`, `backend/tests/integration/dedicated.mjs`, `backend/tests/e2e/dedicated.mjs` |

The repository uses its existing npm dependency lockfile. This checkout has no Git metadata for a commit. Local test evidence is written to `test-results/dedicated-http.json` and `test-results/dedicated-db.json`. No push or deployment was performed.

