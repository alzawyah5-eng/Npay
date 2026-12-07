# Npay implementation and verification report

Date: 2026-11-30, Asia/Dubai. Scope: only the independent Npay repository and its isolated synthetic database. No push, deployment, vendor sandbox, real identity image, real customer payment or real payout was performed.

**Result: integrated local backend and master dashboard demonstrated. Flutter source added but not built. The requested full local-completion definition is NOT met. Production release: NO-GO.**

## Implemented

| Area | Concrete result |
|---|---|
| Workspace | Exact npm dependencies/lockfile, Node pin, actual frontend/backend paths, generated backend environment, Compose plus optional Windows PostgreSQL fallback |
| Persistence | PostgreSQL 17.12 exercised; checksummed migrations; separate API/worker/migration/read roles; deterministic aggregate locking; durable outbox/inbox; balanced append-only SQL journals/audit; SQL projection-integrity trigger |
| Identity | Named master/maker/checker/compliance/auditor seeds with unique random passwords; explicit mock IdP; chosen agent password; salted scrypt; encrypted MFA; TOTP/enrollment URI; hashed expiring single-use invitations; separate synthetic contact codes; short sessions; revocation/suspension; independently reviewed access recovery |
| Treasury | Verified synthetic backing with unique evidence, separate external mock balance/as-of, available/reserved capacity, agent requests, direct allocation/recovery, maker/checker, recent MFA, idempotent posting, stale/unbacked/frozen rejection |
| Customers/KYC | Consent, synthetic phone verification, keyed dedup, ownership, encrypted manual fields and front/back fixtures, OCR suggestions, explicit mock government/AML evidence, current-revision discrepancy review, independent compliance, audited document/manual-evidence access |
| Transfers | Both AED→BDT/bKash and AED→PHP/GCash mock routes; approved versioned rational pricing/fees/limits; immutable quotes/beneficiary version; canonical consent hash; independent collection evidence; atomic reservation/outbox; stable provider reference; query-only unknown recovery; confirmed receipt; evidence-driven release/compensation |
| Accounting | Versioned commission accrual, separate maker/checker settlement, compensating commission journals, reconciliation of projections/orders/debits/balance, freeze on breaks; settled-commission returns fail closed |
| Worker | Independent NestJS process; durable payout jobs and synthetic notification inbox delivery; repeated execution does not duplicate payout or posting |
| Dashboard | Actual HTTP sign-in and role-scoped overview, agents, treasury/wallets, top-ups/allocations/recovery, KYC/evidence, transfers, payments, pricing/commissions/settlements, reconciliation, reports, provider status, staff list/audit; responsive accessible controls and clear API errors |
| Mobile source | Agent login/activation, customer/manual ID/fixture capture forms, beneficiary creation, server quote display, exact consent/payment submission, wallet/journals/top-ups, history/receipt lookup, profile; memory-only session and no automatic financial retries |
| Contracts | Public OpenAPI document with 35 commands and 25 read paths; schema validation; generated TypeScript/Dart endpoint inventories; frontend implementation imports remain prohibited |
| Operations | Safe error metadata, correlation IDs, origin checks, auth/API rate limits, checksummed application snapshot/restore, disposable-only reset guards, startup and acceptance scripts |

Business rules are centralized in `backend/packages/domain/index.mjs`; dispatch is centralized in the NestJS controller. Original per-feature placeholder READMEs remain. This is a local modular monolith, not a set of separately completed feature services.

## Actual changed files

[Changed source/document files](changed-files.txt) lists actual additions/modifications relative to the initial scaffold; [FILE-TREE.txt](../FILE-TREE.txt) lists all repository source/documentation files. The directory was not a Git checkout, so no Git diff/commit/push was made.

Modified original files: `.gitignore`, `README.md`, `FILE-TREE.txt`, `backend/.env.example`, `backend/README.md`, `backend/api/README.md`, `frontend/README.md`, `frontend/agent-mobile/README.md`, `frontend/master-admin/README.md`.

Added implementation includes root npm/toolchain files; API/worker entrypoints/manifests; three SQL migrations, repository and backup helpers; all eight backend package implementations; public OpenAPI/generated clients; local/validation scripts; domain/PostgreSQL/HTTP tests; Next.js application/styles/config/browser tests; Flutter application/forms/API/send flow/tests; runbook and ADR 0002. Next.js generated its own `frontend/master-admin/AGENTS.md` guidance. Runtime environments, credentials, PostgreSQL data, build outputs and test artifacts are ignored and excluded from the source inventory.

## Exact verification evidence

| Command/check | Actual result |
|---|---|
| `npm.cmd install --ignore-scripts` and lockfile refresh | Dependencies resolved; exact-pinned lockfile generated |
| `npm.cmd audit --audit-level=low` | **0 known vulnerabilities** at the time run; not an independent security assessment |
| `npm.cmd run db:migrate` repeated | Passed against isolated PostgreSQL 17.12; migration checksums recognized |
| `npm.cmd run db:seed` | Passed; unique synthetic staff credentials written privately |
| `npm.cmd test` | **32 tests passed, 0 failed, 0 skipped** |
| `NPAY_TEST_CONFIRM=npay_local_disposable` + `npm.cmd run test:integration` | **9 reported tests passed, 0 failed, 0 skipped**: parent acceptance plus 8 database subtests |
| `npm.cmd run test:e2e` | **61 HTTP status assertions passed** with the independent worker; both completed corridor receipts, exact wallet arithmetic, matched reconciliation, scoped denial and revoked session |
| `npm.cmd run test:browser` | Chromium **2 tests passed**: named master/scoped views/logout and accessible invalid-credential handling |
| `npm.cmd run typecheck` | Passed for backend and Next.js |
| `npm.cmd run build` | Passed: API/worker TypeScript compilation and optimized Next.js build/static page generation |
| `npm.cmd run contracts` and generator `--check` | 35 commands/25 reads generated and freshness verified |
| `npm.cmd run lint` | Custom JavaScript syntax/frontend-boundary checks passed; **not a full ESLint, Dart lint or security scan** |
| `node backend/scripts/validation/scan-generated-secrets.mjs` | Generated local encryption/lookup/webhook keys and migration password absent from all inventoried source files; targeted check only |
| `flutter --version`, `dart --version` | Commands unavailable |
| Flutter analyze/widget/API tests/APK/iOS build | **Not run**; no SDK/native runners/dependency lockfile available |
| Docker Compose startup | **Not validated**: Docker client present, daemon unavailable/restricted. The Windows PostgreSQL fallback was used successfully |

Domain tests cover exact arithmetic, environment isolation, encryption/password/signature primitives, invitation/contact/MFA/session expiry, activation/suspension/recovery, backing freshness/uniqueness, request-vs-credit separation, duplicate keys, approval/MFA separation, scope/dedup/private docs, KYC prerequisites, both routes, quote/beneficiary/KYC expiry, missing consent/payment, unknown/late/duplicate events, no-debit release, competing spends, recovery of available funds only, compensations, commission settlement, freeze, public validation, canonical hashing and notification replay.

Database tests exercise real parallel connections under API/worker roles, rejected schema/journal modifications, SQL balance validation, parallel overspend rollback, concurrent duplicate top-up posting, persistent outbox/repository restart for both routes, unknown-reserve persistence, and checksummed application backup/restore. They are not abrupt external-provider crash tests or full physical/PITR disaster-recovery evidence.

Failures found and corrected: incorrect script-relative paths; quote hashes unstable after JSONB field reordering (fixed with canonical encoding); callback/render type errors; disabled prior principal shadowing a recovered identity; a revoked-session test expecting 403 instead of correct 401; cold browser timeout/ambiguous alert selectors; notification-aware integration assertions. Successful reruns are recorded above. An optional owned-service harness initially timed out on cold API startup; its readiness window was extended. Direct service startup and HTTP acceptance passed. A later development-server browser rerun had 1 timeout/1 pass; after stopping hot reload and starting the production build, the final Chromium rerun passed **2/2 in 19.1 seconds**. Development-server instability remains an operating caveat.

## Demonstrated synthetic transfer/top-up

The executable `backend/tests/e2e/http.mjs` logs in named staff, creates a physically documented agent, obtains independent onboarding approval, issues an invitation, verifies both mock contacts, enrolls TOTP and sets an agent-chosen password. Finance records/approves AED 2,000 synthetic backing, allocates **AED 1,000**, and posts a separately approved **AED 200 top-up**. Repeated posting does not repeat the credit.

The agent registers a consenting synthetic customer, verifies its mock phone, enters manual Emirates ID fields and both synthetic sides, then submits KYC. Compliance accesses/reviews the evidence and approves the current revision. For each corridor, maker/checker approve pricing; agent chooses a beneficiary and receives an exact quote; finance separately verifies collection evidence; agent accepts the canonical quote and submits.

Each transfer sends **AED 100**, charges **AED 5**, and reserves/consumes **AED 105**. bKash receives **BDT 3,000** at the synthetic rate; GCash receives **PHP 1,500**. Two successful transfers consume **AED 210**. Final internal agent capacity: **AED 990 available, AED 0 reserved**. Both authoritative mock receipts exist; reconciliation is **MATCHED**. The script confirms agent treasury access is denied, then suspension revokes its session. External mock balance remains separately labeled; allocation/top-up is not an external transfer or customer receipt.

## Startup and operating commands

Fresh environment: `npm.cmd ci --ignore-scripts`, `npm.cmd run local:init`, `npm.cmd run db:up` (or `db:embedded:start` on Windows), `db:migrate`, `db:seed`, `build`. Do not repeat init/seed over the generated existing environment. Run `dev:api`, `dev:worker`, `dev:admin` in separate terminals. Dashboard **http://localhost:3000**, API **http://127.0.0.1:4100/v1/health**.

Credentials are only in ignored `backend/private/synthetic-identities.json`. Local MFA: `node backend/scripts/local/mfa.mjs master@npay.test`. No secret values are in this report. See [README](../README.md) and [runbook](13-local-runbook.md) for native preparation, destructive-operation guards, backup/restore and test sequencing. Source tooling sources: [Nest compatibility](https://docs.nestjs.com/faq/versions), [Next installation](https://nextjs.org/docs/app/getting-started/installation), [Flutter releases](https://docs.flutter.dev/release/release-notes).

## Outstanding defects, coverage limits and integration blockers

- **Mobile acceptance is blocked.** Flutter source has not compiled/analyzed/run; native runners, `pubspec.lock`, emulator routing/debug network policy and device tests remain outstanding. Native scanning/camera, actual blur/glare/crop/OCR quality processing and multilingual resources are not implemented. Synthetic fixture generation is the current capture behavior.
- The dashboard uses general action forms/text filters rather than complete specialized workflows. Staff creation/role administration, editable agent limit/corridor policies, advanced reports/date filters, formal support case workflow and complete localization remain incomplete. Do not equate screen presence with full product acceptance.
- Public contracts contain request schemas and endpoint inventories, but full typed/generated response models/SDKs and exhaustive HTTP response-contract testing remain incomplete.
- Database ownership is primarily enforced by the application. Separate runtime roles and financial integrity triggers are tested, but normalized foreign-key ownership/RLS and fine-grained API-vs-worker aggregate isolation are not implemented. A compromised runtime can see broad encrypted state and affect nonfinancial configuration; production security gates are unmet.
- Mock IdP/contact transport, synthetic verification/AML/collection and provider balance/order behavior are not real integrations. No actual provider currency balance or account capability was observed. Mock webhook HMAC is expressly not a PhotonPay signature implementation. Every real adapter lacks verified vendor contracts/entitlements/credentials/approval.
- Unknown outcomes remain held and reconciliation breaks freeze; independently approved exception resolution/unfreeze and settled-commission recovery need further implementation. No unsafe override is provided.
- Backup testing restores application tables with matching schema/keys. Full PostgreSQL physical backup/PITR, lost-key recovery, tamper-resistant audit retention and disaster recovery are not demonstrated. There is no independent penetration/dependency/secret-scan attestation or complete adversarial/every-screen acceptance coverage.
- Full lint/Flutter/browser cross-device/accessibility audits and abrupt worker crash across a real network side effect have not passed. Passing the listed tests does not satisfy every scenario in docs/07.

**Release NO-GO** until all requirements of [docs/06-security-and-release-gates.md](06-security-and-release-gates.md) have signed evidence: licensed UAE operating/agent/funds model; PhotonPay account-specific consumer-remittance/corridor/settlement/webhook/return approval; approved identity/AML/privacy/collection; finance-approved ledger/liquidity/reconciliation; independent security, sandbox, recovery and operations acceptance; explicit production authorization. Missing approvals do not enable live execution.
