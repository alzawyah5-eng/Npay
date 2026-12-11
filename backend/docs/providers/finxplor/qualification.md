# Npay Finxplor qualification, 7 December 2026

The owner supplied the v1 contracts and authorized read-only sandbox inquiries, local mocks and database work. The source contract is archived in [api-contract.md](api-contract.md). The authenticated account observations below came from the dedicated Npay sandbox key at `https://sandbox.finxplorconnect.com`. Examples from the reference are identified separately. No external transfer or production request was made.

## Latest verification on 7 December 2026

### First external sandbox trial

**Decision — external transfer NO-GO.** The authenticated agent workflow can obtain provider estimates for Bangladesh COTC, Pakistan bank deposit, and India bank deposit or UPI. The mobile practice receipt records a simulated debit on the device. Philippines GCash is a separate PhotonPay workflow.

| Gate for one Finxplor trial | Evidence on 7 December | What clears the gate |
|---|---|---|
| Spendable test funds | The merchant portal shows USD 99,988.37 available and a completed USD 100,000 admin funding addition. The API reports the same balance, USD −11.63 available and zero holds. The API response supplied no comparable wallet ID. | Establish which wallet the API uses, reconcile the difference and verify sufficient positive API availability for the agreed total debit. |
| Destination and recipient | Listed methods can be estimated. Only the UAE appears in permitted countries and the field's direction is unconfirmed. The local approved test fixture file is absent. | Confirm one account-specific destination and method, an allowed purpose and a provider-approved synthetic sender/beneficiary case with the necessary fields. |
| Price before submission | The quote returns an indicative rate and receiving amount. The documented create call executes immediately and returns the fee and total after submission. | Verify enforceable pricing, validity, fee, debit cap and receiving amount before an agent accepts terms. |
| Outcome and recovery | The portal recorded five `SYS_001` errors across three transfer-detail references. The history list is readable. Individual final outcomes remain unverified. | Verify a successful detail lookup using a known valid sandbox reference, recovery after a lost create response, duplicate-key behavior, final status and financial evidence sufficient for reconciliation. |
| Npay execution path | The mobile submission, checker decision, reservation, dispatch worker, original-reference recovery and financial reconciliation now share the same persisted order. The compiled endpoints were exercised using a mock provider. | Install verified trial-specific evidence, use independent operator accounts and perform one separately authorized provider trial. See the [sandbox trial runbook](sandbox-trial.md). |

The client preserves `SYS_001` when a provider error body contains that exact code. The portal counts provide separate evidence about the historical failures.

The qualified worker rehearsal passed eight end-to-end scenarios and 85 HTTP checks with synthetic operators and mock provider responses. It covered all four transfer methods, concurrent requests, a lost acknowledgement, a known reference with incomplete pricing, bounded detail retries, exact settlement, verified release and a held fee mismatch. The dedicated development database applied `012_finxplor_trial_execution.sql` with SHA-256 `514310ede8d8aaff99e924c5da56b1bc6028557b70d37f5ef646fa35ace1a1d8`. After the rehearsal the operational trial tables contained zero orders and zero events, and all run-specific fixture tables had been removed.

The backend build, 150 unit tests, 13 PostgreSQL tests and 91 HTTP fixture checks passed during this audit. The compiled agent API passed another 22 HTTP checks using six authenticated Finxplor catalogue and estimate reads. All four methods returned estimates and remained ineligible for draft creation. The provider create endpoint received zero requests during these tests.

### Earlier implementation verification

The attached master prompt reissued the eight existing contracts. Newly verified behavior includes operator-level database access on drafts and reviews, revalidation of permission at creation, exact quote cross-checking, cumulative transfer history and deferred polling under a shared quota.

| Applied account migration on PostgreSQL 17.12 | SHA-256 |
|---|---|
| 010_finxplor_operator_scope.sql | `4542f5c78bfb0d2f5d9a672a73c60ba69fb6575fc9c1949517ad8b933cbb0387` |
| 011_finxplor_transfer_history.sql | `4d13e37ea3a18299adc73fcd201eb1788b9ad67bd635aa6dbb7e645e277f82e3` |

Both migrations passed a transactional rollback rehearsal on `npay_local`. API startup applied both and a repeat startup applied zero. Fourteen Finxplor tables now force RLS. The history view uses invoker privileges. A measured history lookup returned four references in 0.279 ms on this dataset. A signed-in administrator retrieved all four through the running API on port 4100. The same endpoint returned HTTP 401 without authentication.

A fresh batch of ten authenticated reads confirmed an active USD wallet with nonpositive available funds, six catalogue entries across four methods, four history records, three indicative rates and three USD 1 quotes. All twelve quoted method prices passed exact validation and were recorded across the three quote observations. Finxplor listed only United Arab Emirates in permitted countries. INR's rate was expired and the BDT and PKR rates had no confirmed expiry. Two additional authenticated reads through the compiled agent API confirmed that it withholds all four destination methods. One detail inquiry on a different previously unqueried reference from the account's history returned HTTP 500. The worker preserved the failure. The earlier reference also returned HTTP 500. Individual transaction status and its failure cause remain unverified. No external create request was sent.

| Regression | Verified result |
|---|---|
| Backend units and contracts | 150 passed |
| PostgreSQL integration | 13 passed, including independent-worker recovery, startup readiness and account-scoped history |
| Compiled Finxplor HTTP integration | 84 checks with offline fixtures and 15 checks with authenticated sandbox discovery |
| Full account startup and channel authentication | 2 passed |
| Flutter mobile client | Analysis passed. All 11 tests passed, including indicative draft flows for BDT, INR and PKR. |
| Browser | All 4 passed against the ready backend. Two dashboard tests failed during the initial run around the cutover. |
| Builds and static checks | Backend and dashboard builds and typechecks passed. 88 JavaScript modules checked, 27 endpoint schemas verified. |
| Dependency advisories | Both backend and dashboard npm audits reported zero known vulnerabilities. |

During the approved idle window the dedicated `npay-postgres` container completed a smart shutdown. PostgreSQL's start timestamp changed from 1 December 06:00:01 UTC to 7 December 10:07:26 UTC. Independent pre/post checks matched all 12 stored session digests, the reserved mock balances and original attempt. The attempt still returned OUTCOME_UNKNOWN. AES-GCM authentication and a prior ciphertext fingerprint matched for the existing profile and all four documents. A fresh administrator session reached the local Finxplor monitor and PhotonPay alerts endpoint, both HTTP 200. The initial rehearsal process exited before startup was ready. The corrected readiness check passed against the actual new postmaster and a regression case covering early connection failures. The complete revised wrapper was not rerun through a second physical restart.

### Changed files

| Directory | Files |
|---|---|
| Npay root | `README.md`, `package.json` |
| `backend/database/accounts/` | `010_finxplor_operator_scope.sql`, `011_finxplor_transfer_history.sql` |
| `backend/api/src/modules/` | `finxplor.service.ts`, `finxplor.controller.ts` |
| `backend/integrations/finxplorconnect/` | `client.mts`, `transfers.mts`, `monitor.mjs`, `client.test.mts` |
| `backend/tests/integration/` | `finxplor.mjs`, `finxplor-monitor.mjs`, `finxplor-restart.mjs` |
| `master-admin/` | `src/features/transfers/finxplor-monitor.tsx`, `tests/finxplor.spec.ts` |
| `backend/docs/providers/finxplor/` | `operations.md`, `qualification.md` |

Prior migration bytes and PhotonPay source were preserved. External creation, real reservations and ledger postings remain disabled. The physical rehearsal used the retained offline mock reservation.

## Earlier qualification and endpoint evidence

| Endpoint | Implementation and sandbox result | Limitation |
|---|---|---|
| POST /api/v1/transfers/quote | Exact JSON number request. Authenticated USD 1 queries returned four indicative methods each for BDT, PKR and INR. | Method names alone do not establish permission. Provider supplies no binding price, fee or maximum debit. |
| POST /api/v1/transfers | The qualified sandbox worker uses the documented request with a durable dispatch claim. Default settings keep dispatch disabled. | Create executes immediately. Provider-approved beneficiaries and enforceable pre-execution terms are missing. |
| GET /api/v1/transfers/payout-routes | Account catalogue read succeeded. Bangladesh COTC has one listed option, Pakistan bank has two, India bank has two and UPI has one. | Zero agent-eligible destination options after permission checks. The Philippines was deferred. |
| GET /api/v1/transfers/:transactionId | Request-reference matching, bounded polling and durable error history. A detail read on a reference from this account’s history returned HTTP 500 without a recognized application code. | Individual details and financial finality unverified. No provider reference was inferred or submitted. |
| GET /api/v1/transfers | Authenticated history returned four pre-existing entries with reference fields. Envelope, totals, page boundaries and checkpoints validated. | Complete row schema and financial settlement fields unconfirmed. |
| GET /api/v1/wallet/balance | Active USD wallet, positive gross balance, negative available balance, daily and monthly limits present. | Per-transaction limit was absent. Wallet funds cannot back a transfer. |
| GET /api/v1/exchange-rates | Three authenticated pair reads. USD/INR expired on 28 July 2025 UTC. USD/BDT and USD/PKR had explicit null expiry. | Each is a published observation. None establishes a guaranteed executable rate. |
| GET /api/v1/currencies | Retrieved catalogues, grouped pairs, permitted currencies and countries. Permitted currencies included USD, BDT, INR and PKR. The only permitted country was United Arab Emirates. | Finxplor has not established whether that country field describes origin, destination or both. Destination approval cannot be inferred. |

## Database and verification

Verified target: `npay_local`, PostgreSQL 17.12, `npay_accounts` with superuser and BYPASSRLS both false. The migration sequence had zero pending entries after application. The original PhotonPay ledger and its schema were outside these migrations.

| Account migration | SHA-256 of applied SQL |
|---|---|
| 006_finxplor_monitoring.sql | `15faab1239bfa706f81e4d2d0c7f342caf81aeb424e82fe5666a2911791589cf` |
| 007_finxplor_observed_values.sql | `623a66c84734dbfa72f6849ad9f225e77f1ab68bb7ce55c697e3910be7c85a76` |
| 008_finxplor_mock_terms.sql | `1317b0754bfd3da4e2b4856b461b05b004b5ea1771fb68a80ee2ad4fc492bcdb` |
| 009_finxplor_quote_observations.sql | `6c7b2a9e3ff75d56008e577ff32279aee881552519f8d0db6206cc4d57c4e828` |

Authenticated quote reads for all three pairs were matched to their committed method and price rows in PostgreSQL. The local HTTP fixture exercises Bangladesh COTC, Pakistan bank, India bank and India UPI through authenticated draft creation, replay, independent review, and denied submission. The authenticated HTTP test exercises all four destination denials. Database tests use separate connections to test concurrent reservations, quotas, expired leases, late workers, immutable attempts, scoped visibility and pool reconnection. A child process was terminated immediately after committing a mock reservation. Its successor recovered the original unknown outcome without a second claim. No physical PostgreSQL restart was part of this rehearsal.

| Verification | Result |
|---|---|
| Node unit and contract tests | 149 passed |
| Finxplor PostgreSQL integration tests | 10 passed |
| Compiled feature HTTP checks | 82 passed with synthetic provider data and 15 passed with authenticated sandbox reads |
| Admin browser tests | 4 passed, including monitoring and independent review |
| Backend and admin builds | Passed |
| Repository syntax and frontend boundary checks | Passed for 86 JavaScript modules |
| Existing public API schema checks | 27 verified |
| npm advisory audits | Backend and admin each reported 0 known vulnerabilities |
| Full account startup regression | Passed after exact-match key recovery. Both account integration checks passed. |

On 7 December one Windows snapshot from the recovery window contained the original 32-byte onboarding key. Its SHA-256 matched every stored onboarding fingerprint in `npay_local`. AES-GCM authentication succeeded for the existing profile and all four documents before and after restoring the key. The active file and recovery copies have access restricted to the operator and SYSTEM. The damaged file was retained separately in the protected recovery folder. The database and encrypted records were preserved.

The complete account API then started on a temporary loopback port with zero pending migrations. A fresh master-admin session passed the identity check and the authorized Finxplor monitoring read. Logout revoked access. The original API stayed on port 4100 throughout. Run `npm.cmd run test:accounts` to repeat the cold-start and account regression checks. Existing agent records are preserved by this suite. A fresh login by the existing mobile agent requires the agent’s credentials.

## Implementation files

| Area | Files in Npay |
|---|---|
| Adapter and CLI under `backend/integrations/finxplorconnect/` | `client.mts`, `transfers.mts`, `settings.mts`, `discovery.mts`, `monitor.mjs`, `mock-execution.mjs`, `inspect.mts`, `client.test.mts`, `discovery.test.mts`, `README.md` |
| Database | Four files listed in the checksum table under `backend/database/accounts/` |
| API under `backend/api/src/` | `account-main.ts`, `modules/finxplor.controller.ts`, `modules/finxplor.service.ts` |
| Worker under `backend/scripts/local/` | `finxplor-worker.mjs`, optional worker startup in `production-reconcile.mjs` |
| HTTP and PostgreSQL tests under `backend/tests/integration/` | `finxplor.mjs`, `finxplor-monitor.mjs` |
| Admin under `master-admin/` | `src/features/transfers/finxplor-monitor.tsx`, `src/features/transfers/finxplor-drafts.tsx`, `tests/finxplor.spec.ts` |
| Configuration and handoff | Root `package.json` and `README.md`, `backend/.env.example`, and `api-contract.md`, `operations.md`, `qualification.md` under `backend/docs/providers/finxplor/` |

## Evidence still needed

- **Pricing and funding.** Obtain a binding quote or equivalent enforceable rate, validity, exact fee, maximum wallet debit and minimum receiving amount. Confirm transfer limits, supported funding currencies, funding rules and current available funds. Local controls cannot constrain a debit determined after submission.
- **Merchant and routes.** Confirm the direction of permittedCountries, account-specific permission for the requested destinations, route metadata, per-method fields, sender identity formats, and approved synthetic test beneficiaries for COTC, bank and UPI. Confirm AED funding separately if needed. The supplied historical BUS_014 has no verified meaning for Npay.
- **Recovery and reconciliation.** Obtain documented status meanings, settlement finality, transaction detail identifier semantics, list-item and hold schemas, duplicate-key retention and replay, timeout lookup, rounding, provider wallet movement semantics, complete error codes and rate-limit scope. Clarify refund, reversal, cancellation, polling and authenticated webhook support. No such operations were inferred.
- **Business authorization.** Approve Npay’s customer pricing, FX, risk, remittance purposes, limits, compliance controls and accounting policy for each corridor. Production also needs separate credentials, authorization, enforced MFA for sensitive finance actions and independently verified maker/checker assignments. A single admin reviewing an indicative draft cannot authorize payout.

Local mocks and authenticated sandbox reads are qualified within the stated limits. Deployment and all external transfer submissions remain blocked. Reproduction commands and service entry points are in [operations.md](operations.md).
