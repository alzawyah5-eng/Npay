# Finxplor sandbox operations

Run these commands in PowerShell at the Npay root with Node 24. Credentials are loaded from the protected backend environment. The target is Npay’s dedicated PostgreSQL database on loopback port 5433. Account migrations run at account API startup. An independent migration check is available even when the onboarding key prevents account API startup.

```powershell
node --env-file=backend/.env --input-type=module -e "import {accountPool,bootstrapAccounts,accountMigrationPlan} from './backend/database/accounts.mjs';const p=accountPool(process.env);try{console.log(await bootstrapAccounts(p,process.env));console.log('Pending',(await accountMigrationPlan(p)).length)}finally{await p.end()}"
npm.cmd run finxplor -- diagnostics
npm.cmd run finxplor -- sync-once
```

Diagnostics reads stored evidence. Sync schedules up to seven due reads. A routes job uses two API requests. The API, worker and CLI share ten read slots per rolling minute. Calls count towards the limit even if a response fails. Allow time for the quota to replenish between batches.

| Command after `npm.cmd run finxplor --` | Result |
|---|---|
| `sandbox-connection` | Tests authentication with one currency read |
| `currencies` | Shows currency catalogue, grouped pairs and merchant permissions separately |
| `payout-routes` | Shows catalogue labels and counts of unrecognized entries |
| `transfer-options` | Shows options satisfying both the catalogue and destination-permission checks |
| `wallet` | Shows signed provider balances, limits, hold count and transfer usage counters |
| `exchange-rate USD/INR` | Reads the pair, master rates, margin and provider validity window |
| `quote USD/BDT 1.00` | Reads estimates for USD 1.00. Substituting PKR or INR checks that pair |
| `list-transfers 1` | Reads one page of history with restricted reference and status fields |
| `transfer-status <provider-reference>` | Checks the original reference once |
| `watch-status <provider-reference>` | Registers a reference already observed by a history sync and checks it when due |
| `recheck routes` or `recheck rate USD/INR` | Reschedules one discovery job after new evidence or a corrected parser |

To run the independent worker in a PowerShell session:

```powershell
$env:FINXPLOR_WORKER_ENABLED = 'true'
npm.cmd run dev:finxplor-worker
```

The default sync interval is 900 seconds. The worker waits between claims and responds to Ctrl+C. The existing verification worker also supports the same opt-in. Leases allow concurrent processes to share the queue. Configuration names and defaults are in [the backend environment example](../../../.env.example).

## Data and access

The admin endpoint `GET /v1/admin/finxplor/drafts/monitoring` serves stored evidence for Npay's single sandbox account. It requires a signed-in web administrator. Agent endpoints bind drafts to the authenticated agent. A web review records an independent review decision. It grants no financial authority. Provider credentials stay on the server. The HTTP client pins the HTTPS origin, rejects redirects and disables cookies. No raw provider body, identity document, bank account or API key belongs in the monitoring tables.

| Tables in `npay_app` | Use |
|---|---|
| `finxplor_accounts` | Two fixed scopes for Npay, sandbox and offline mock |
| `finxplor_sandbox_drafts`, `finxplor_sandbox_reviews` | Agent-owned indicative quotation, local quote ID, timestamp, fixture references and admin decision |
| `finxplor_quotes`, `finxplor_quote_methods` | Atomic account-scoped observation and exact method prices for configured sandbox quote reads. New agent drafts link to the observation. Older drafts retain their original indicative pricing. |
| `finxplor_jobs`, `finxplor_read_slots` | Durable schedule, lease, checkpoint and rolling request budget |
| `finxplor_observations` | Append-only redacted event, account/job reference, SHA-256 digest, recorded time and result |
| `finxplor_wallet_snapshots`, `finxplor_rate_observations` | Signed BIGINT minor units, exact decimal FX and nullable provider expiry |
| `finxplor_mock_capacity`, `finxplor_mock_attempts`, `finxplor_mock_terms` | Mock-only agent and provider funds, immutable attempt, request digest, actors, approved synthetic amounts, cap and expiry |
| `finxplor_mock_results`, `finxplor_mock_exceptions` | Timestamped acknowledgement or uncertain outcome, actual mock fee/debit, reconciliation exceptions |

The database connection must resolve to `npay_local` under `npay_accounts`. Scoped operational and mock tables enforce RLS with a transaction-local account ID and composite FKs. The dedicated account role owns its application schema. A compromised schema owner or administrator is a privileged trust boundary. A future multi-organization deployment requires authenticated tenant mapping and separated migration/operation roles. Mock approval inputs are internal fixture evidence. There is no HTTP route to the mock executor.

## Pricing, recovery and reconciliation

All supported money currencies in this adapter have two fractional digits. Unsupported currencies fail validation. JSON number tokens are read losslessly. Business arithmetic uses integer minor units and exact decimal rates. The wire serializer emits numeric JSON amounts. Synthetic reconciliation compares the provider-reported receiving amount against the local half-up diagnostic, principal plus fee against total, and previous minus current wallet balance against total. Finxplor’s rounding policy and balance semantics still require confirmation. Agent funds, provider wallet, customer pricing, Npay margin and commission are distinct. A snapshot never creates spendable capacity.

Route admission intersects the merchant currency catalogue, permitted currencies, grouped pairs, destination-country evidence and method-specific options. PHP is outside this integration’s active destinations. An indicative quote uses an Npay draft ID, capture time and local display freshness setting. Customer price, provider quote ID, fee and debit commitment remain unknown. Finxplor’s rate end time only describes the published rate record.

The agent route endpoint returns draft-eligible institutions in `options` and listed institutions on permitted pairs with unverified destination permission in `estimateOptions`. Authenticated `POST /v1/mobile/finxplor/estimates` accepts `currency`, `optionId` and positive USD `amountMinor` as a decimal integer string. It checks the server catalogue and returns the selected method’s validated indicative price, with null fee and total debit. This inquiry records an observation when monitoring is configured. It creates no transfer draft, reservation or provider order.

Each worker claims one job under a short transaction. It performs the external read after commit, then atomically records observations, typed snapshots and its next checkpoint if it still owns the lease. A crashed worker’s lease expires after two minutes. Status polling backs off with jitter and stops after 24 observations. Provider 429, transport and selected server failures get up to three consecutive attempts. Permanent errors and exhausted retries pause the job. Each history scan has a 500-item ceiling, validates page arithmetic and checks repeated references and changing totals. A local history match or a status of Completed cannot settle a ledger. Inspect alerts in admin monitoring. Use the original reference for investigation.

The mock execution transaction claims one immutable intent and idempotency key, binds a canonical digest of the payload and terms, and reserves both synthetic balances under an account lock. An ambiguous acknowledgement retains the claim. A second invocation reads its existing outcome. Mock evidence survives pool/process restarts. Neither an acknowledgement nor a mismatch writes any journal, releases funds or creates commission. Production recovery requires verified status, identity, amounts, finality and an approved posting policy.

## Reproduce the tests

### Operator access and transfer history

Account migration 010 enforces row security for draft and review reads and inserts, including for the table owner under ordinary queries. Each checked-out connection receives the authenticated operator ID for one transaction. PostgreSQL checks the role in `npay_app.accounts`. An agent can read their own drafts and reviews and insert their own drafts. A web admin can read drafts and record an independent indicative review. Connection reuse clears the operator context. The runtime schema owner can alter policies or forge session context and must remain trusted. The mobile and web clients communicate through the authenticated API.

Opening the route chooser can reuse a 30-second catalogue. Saving a new draft requires another merchant entitlement and route lookup. An existing idempotent draft can still be retrieved after a route disappears. Duplicate provider option identities make the catalogue ambiguous. Npay checks that the provider's USD source amount times its exact rate yields the stated receiving amount under local half-up rounding to the destination minor unit. A disagreement blocks use of the estimate. Locally linked drafts inherit their quote observation's timestamp.

Account migration 011 adds `npay_app.finxplor_transfer_history`, a security-invoker view over immutable list and detail observations. The admin monitor shows the 50 most recently observed distinct account-scoped references across pages. The last reported status and the time last seen are separate. An observation after Completed reporting another status raises a persistent review flag. These observations cannot authorize a settlement. Due history reads enqueue bounded detail polling for Processing references. Existing paused or leased detail jobs retain their state. Local quota exhaustion defers a job and preserves its provider retry budget.

### PowerShell commands

```powershell
npm.cmd run build:backend
npm.cmd test
npm.cmd run test:finxplor:db
npm.cmd run test:finxplor
npm.cmd run test:finxplor -- --sandbox-reads
npm.cmd --prefix master-admin run build
npm.cmd --prefix master-admin run test:browser -- finxplor.spec.ts
```

The PostgreSQL concurrency suite retains synthetic records in the dedicated mock account for audit. The HTTP suite rolls back its isolated fixture tables.

During an approved idle window, run `npm.cmd run test:finxplor:restart -- --idle-restart` after the database suite. This physically restarts Npay's dedicated PostgreSQL container, briefly interrupting database availability. The rehearsal checks the original mock claim, reserved amounts, unknown outcome, stored sessions, onboarding key, encrypted records and applied migration checksums. It checks for other connections before initiating smart shutdown. Do not start other tests or sign in during this comparison.
