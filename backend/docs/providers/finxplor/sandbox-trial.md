# Finxplor sandbox transfer trial

Npay supports one independently funded sandbox instruction at a time. The external worker uses the documented Create Transfer and Get Transfer Status endpoints. The agent and administrator use their existing authenticated Npay accounts. Both operational flags remain off until a specific instruction qualifies. A simulated receipt in the mobile practice flow is separate from this workflow.

## Prepare an instruction

1. Verify the Finxplor sandbox account, destination entitlement, institution, remittance purpose and provider-approved synthetic sender and beneficiary. Install the approved case in the existing protected `backend/private/finxplor-sandbox-fixtures.json` using the format in the integration README. Each case binds its local sender and recipient aliases to one catalogue option. The provider receives the documented identity fields only on a qualified dispatch.
2. Obtain an enforceable provider commitment covering the exact USD principal, USD fee, maximum USD debit, rate, receiving amount and expiry for that request. An indicative quote or a locally chosen cap does not constrain the immediate-execution API. Validate the available USD wallet, the meaning of its limits and holds, a uniquely allocated funding source, and provider evidence for recovering the original reference and verifying final settlement. Qualify a status example with identifiable parties, actual pricing and attributable wallet movement.
3. The agent saves a draft with both synthetic aliases. The admin downloads **qualification details** from the draft in the dashboard. This uses the authenticated `GET /v1/admin/finxplor/drafts/:id/binding` endpoint. It returns the environment origin, SHA-256 account binding, draft ID, both assigned operator IDs, canonical request digest, option, currency and source amount. Protect this metadata on the backend.
4. An independent Npay qualification authority reviews the evidence. Maintain its Ed25519 private signing key outside the app, worker and database. Install only its SPKI DER public key encoded as Base64 in `FINXPLOR_TRIAL_AUTHORITY_SPKI`. This signs Npay's record of verified provider and financial evidence. It cannot create a provider guarantee or grant a destination permission.
5. Starting from the downloaded binding, complete the fields below and sign the exact UTF-8 JSON bytes. Numbers representing minor units are unsigned base-10 strings without leading zeroes. The exact decimal rate uses up to 18 fractional digits. The recipient calculation rounds half up to two local decimal places. Expiry is a UTC ISO instant including milliseconds, such as the format produced by JavaScript `toISOString()`.
6. Stage the signed envelope as `backend/private/finxplor-<draft UUID>-terms.json` with the approved fixtures and restrict writing to authorized operators. Retain the signed file and underlying evidence. When the provider qualifies, configure sandbox reads, the worker, and sandbox execution on the backend and restart those processes. Keep `FINXPLOR_PRODUCTION_ENABLED=false`. Creating an order still requires the agent and a separate checker.

| Additional signed field | Required meaning |
|---|---|
| `feeMinor`, `debitMinor`, `maxDebitMinor`, `receiveMinor`, `rate`, `expiresAt` | Firm, authorized amounts and expiry. Principal plus fee must equal total debit within the authorized cap. |
| `senderDigest`, `beneficiaryDigest` | SHA-256 over the exact UTF-8 provider party IDs expected in the acknowledgement and transaction detail. |
| `fundingRef` | SHA-256 reference for a unique, verified funding allocation dedicated to this draft and its full debit. The database enforces uniqueness. Never mint another reference for the same funding. |
| `destinationEvidence`, `providerGuarantee`, `fixtureEvidence` | SHA-256 digests of retained account-specific permission, enforceable financial terms and approved sandbox party/method evidence. |
| `paymentConsentEvidence`, `complianceEvidence`, `operatorMfaEvidence` | SHA-256 digests of reviewed payment/consent, compliance checks, and independent operator authentication evidence bound to the named operators and instruction. |
| `recoveryEvidence`, `walletSemanticsEvidence`, `settlementEvidence` | SHA-256 digests of verified recovery procedure, available wallet/limits and final status/accounting semantics. |

The signed envelope contains two Base64 strings, `payload` (exact file bytes) and `signature` (Ed25519 signature over those bytes). The signing workstation can produce the envelope with Node 24 using the following command, substituting its protected local file paths. It emits the signed envelope only. Npay verifies it again before approval and dispatch. Rotating the Finxplor sandbox API key invalidates its previous account bindings.

```powershell
node --input-type=module -e "import {readFileSync,writeFileSync} from 'node:fs';import {sign} from 'node:crypto';const [terms,key,out]=process.argv.slice(1);const b=readFileSync(terms);writeFileSync(out,JSON.stringify({payload:b.toString('base64'),signature:sign(null,b,readFileSync(key)).toString('base64')}),{flag:'wx',mode:0o600})" reviewed-terms.json authority-private.pem signed-envelope.json
```

## Execute and reconcile

- **Agent mobile** → saved draft → **Check submission requirements**. The agent reviews the firm amounts and expiry, then selects **Submit for checker approval**. The authenticated submit endpoint accepts only the terms digest and the original draft UUID as the idempotency key. An exact repeat returns the same order. Changed terms require a new authorized instruction.
- **Master admin** → sandbox transfer monitoring or draft → **Check transfer status** → **Approve and reserve** or **Decline transfer**. Previous draft review is distinct from approval to use funds. Only the independently assigned checker can reserve the exact debit. One outstanding reservation spans the dedicated sandbox wallet, including outstanding outcomes and manual review. An unused queued reservation can expire safely before dispatch.
- The worker commits a fenced dispatch claim before attempting a single `POST /api/v1/transfers`. The original draft UUID is the provider `idempotencyKey`. Operator transactions use row locks and immutable reservation events. All network I/O occurs outside those transactions. The shared database limiter covers worker reads and creates. The worker performs fresh permission, rate and balance checks before the claim.
- Acknowledgement records reported financial amounts. Completion requires a separate authenticated `GET /api/v1/transfers/:transactionId` matching the stored reference, beneficiary, sender, exact principal, fee, debit, exchange rate and receiving amount. The wallet movement must also account for the debit. Missing or conflicting evidence retains the reservation. Completion consumes it once. A verified no-debit/no-payout failure releases it once. Accounting effects are confined to the Finxplor sandbox reservation journal in `npay_app.finxplor_trial_events`.
- A timeout keeps the reservation. When an authenticated acknowledgement identifies the order, the worker polls that reference even when the acknowledgement's financial details were incomplete. When no provider ID arrived, use independently verified provider evidence connecting the original idempotency key to one specific provider ID. The public list contract does not promise recovery by client key.
- For such recovery, stage a signed `backend/private/finxplor-<draft UUID>-recovery.json` envelope. It uses the same authority and encoding. Required payload fields are `purpose` = `npay-finxplor-recovery-v1`, `origin`, `accountDigest`, `draftId`, `termsDigest`, `bodyDigest`, `providerRef` and `providerEvidence` (SHA-256 of the reviewed mapping/evidence). If account movement is otherwise unavailable, include verified USD `walletMinor.previousBalance` and `walletMinor.currentBalance` strings. A failure additionally requires verified `noDebit:true` and `noPayout:true`. The worker independently reads that provider reference. Conflicting financial evidence requires investigation.
- `SYS_001` and transient errors defer lookup with capped backoff. Bounded retries move the order to manual review with funds retained. The dashboard checker can recheck eligible lookup failures. Recovery has no path back to Create Transfer. If the provider cannot identify an ambiguous instruction or supply independent evidence, retain it for investigation.

## Run and verify from the Npay project root

```powershell
npm.cmd run test:finxplor:trial
npm.cmd run test:finxplor:db
npm.cmd run test:finxplor
npm.cmd run build:backend
npm.cmd run dev:api
```

In separate terminals, `npm.cmd run dev:finxplor-worker` starts the configured worker and `npm.cmd run dev:admin` starts the dashboard. The app uses the existing mobile API configuration. The default development settings keep external sandbox execution off. The trial suite uses uniquely named test-owned objects under `npay_app` in `npay_local`, independent PostgreSQL connections, synthetic operators and an in-process provider. It removes those test objects on completion. It never uses the merchant API key or sends party information to Finxplor.
