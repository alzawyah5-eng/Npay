# FinxplorConnect partner integration

Npay uses FinxplorConnect for money transfers only. The agent app and account API use the sandbox catalogue and quotes for USD funding to Bangladesh (COTC), Pakistan (bank account) and India (bank account or UPI). The underlying read client also supports PHP discovery. The Philippines is outside the Finxplor app flow.

## Agent and administrator workflow

Finxplor is the designated payout provider for the Finxplor delivery methods in India, Pakistan and Bangladesh once Npay has verified customer payout authorization for the selected method and destination. A customer request remains in local review while authorization or binding payout terms are outstanding. The current integration checks the sandbox catalogue and supports execution with synthetic trial instructions only.

The signed-in agent workflow saves an estimate for an assigned customer. Registered customers cannot enter the fixture-only sandbox execution workflow. For an independently approved, funded test instruction, see the [trial runbook](../../docs/providers/finxplor/sandbox-trial.md).

1. Set `FINXPLOR_SANDBOX_API_KEY` in the existing protected backend environment. Start the account API and master admin normally. Account migration `005_finxplor_transfer_drafts.sql` is additive. The account API needs its original onboarding key to start.
2. Open **Home → Send money** or **Transfers → New transfer**. Choose the delivery option, an eligible customer and their beneficiary. Enter the AED amount and transfer purpose, then select **Get estimate** to open **Review & consent**. The API checks the customer, selected branch, rate and receiving amount again before creating a simulation with encrypted beneficiary instructions. The simulation uses the published AED rate and adds the same AED 5.00 service fee as GCash and bKash. The quote expires after five minutes or when the published rate expires, whichever comes first. **Simulate consent**, **Simulate payment** and **Confirm synthetic transfer** record progress against that quote. Open the customer's transaction history to resume a simulation. Administrators can inspect the recorded timestamps under **Transfers → Sandbox transfer drafts**. Account migration `034_delivery_simulations.sql` adds the step history. Migration `035_aed_delivery_pricing.sql` stores the send currency and fee for new quotes and preserves historical USD quotes. Provider payout remains subject to the existing readiness checks.
3. The agent can open **Saved drafts** and **Check submission requirements**. **Sandbox transfer drafts** in master admin supports an independent review or decline. Review and quote rows are immutable. The list shows the 50 most recent drafts. Reviewing a draft leaves pricing, transfer authorization and settlement outstanding.
4. To test party mapping, place provider-designated synthetic cases in `backend/private/finxplor-sandbox-fixtures.json`. Use a JSON object with `environment` equal to `sandbox`, `synthetic` equal to `true`, and a `cases` array. Each case contains `senderRef` and `recipientRef` (local aliases starting with `TEST-`), `currency`, `deliveryMethod`, the selected `optionId` from the mobile routes API, `remittancePurpose`, and the documented v1 `sender` and `beneficiary` objects. Use the beneficiary country and institution corresponding to that option. The readiness check serializes a matching case offline and returns only blocker codes. Quotes and reviews work without this file.

| Account API | Access and result |
|---|---|
| `GET /v1/mobile/finxplor/routes` | Signed-in agent. Returns available routes and estimate-only options according to the current catalogue and destination permissions. |
| `POST /v1/mobile/finxplor/delivery-requests` | Agent. Requires an idempotency key, customer, option, amount, recipient instruction and reviewed receive amount. Records the request without posting a ledger entry. |
| `GET /v1/mobile/finxplor/customers/:id/recipients?optionId=…` | Agent. Returns previously used recipients for that eligible customer and exact catalogue option, with masked references. |
| `GET /v1/admin/finxplor/drafts/:id/recipient` | Scoped administrator. Returns recipient name, masked reference and transfer purpose for review. |
| `POST /v1/mobile/finxplor/drafts` | Agent. UUID `Idempotency-Key`, `currency`, `optionId`, USD `amountMinor` as a string and optional paired fixture references. Server fetches the exact method quote. |
| `GET /v1/mobile/finxplor/drafts` and `GET /v1/mobile/finxplor/drafts/:id` | Agent-owned history and status. |
| `GET /v1/mobile/finxplor/drafts/:id/readiness` and `POST /v1/mobile/finxplor/drafts/:id/submit` | Agent. Readiness includes fixture matching and pricing blockers. An attempted submission returns HTTP 409 while pricing is indicative. |
| `GET /v1/admin/finxplor/drafts` and `POST /v1/admin/finxplor/drafts/:id/review` | Web admin. Accepts `REVIEWED` or `DECLINED`. Conflicting review replays return HTTP 409. |
| `GET /v1/admin/finxplor/drafts/monitoring` | Web admin. Reads the latest observations, exceptions and audit history from PostgreSQL. |

Run the following from the repository root after the account migration. The rehearsal runs the compiled feature controllers on loopback against uniquely named, transaction-local fixture tables in `npay_local` and verifies rollback. It exercises independent synthetic sessions without opening production accounts or loading onboarding keys.

```powershell
npm.cmd run test:finxplor
npm.cmd run test:finxplor -- --sandbox-reads
```

On 7 December 2026, the catalogue and all four selected method quotes succeeded. The actual quote method fields were `deliveryMethod`, `exchangeRate` and `destinationAmount`. USD 1 returned BDT 119.50, PKR 275.14 or INR 83.62 for the applicable methods. No firm price, fee or debit limit was supplied. No worker job or financial journal is created from these indicative drafts.

Earlier authenticated rehearsals verified discovery and quotes. After onboarding key recovery the full account backend starts on loopback against `npay_local`. The sandbox create contract executes immediately and supplies no documented rate lock, expiry or maximum-debit field. Npay still needs approved beneficiary instructions and enforceable terms for a provider trial.

Authenticated reads use `https://sandbox.finxplorconnect.com` with the `x-api-key` header and redirects disabled. The authenticated sandbox route catalogue and USD/BDT quote succeeded on this origin on 5 December 2026.

## Run the offline checks

Run these commands from the Npay root in PowerShell.

```powershell
node --test backend/integrations/finxplorconnect/*.test.mts
npm.cmd --prefix backend run typecheck
```

## Provider operations

| Provider endpoint | Implemented behavior |
|---|---|
| `GET /api/v1/currencies` | Distinguishes the general catalogue from permissions returned for Npay. |
| `GET /api/v1/wallet/balance` | Reads provider wallet status, gross and available balances, limits and transfer usage. |
| `GET /api/v1/exchange-rates` | Reads exact exchange rates, master rates, margins, effective times and expiry. |
| `GET /api/v1/transfers/payout-routes` | Returns catalogue entries for the four receiving currencies and accepts optional country and receiving-currency filters. Preserves delivery methods and their option labels, including `bankName` on structured options. Counts unlabelled options. |
| `POST /api/v1/transfers/quote` | Prices a **source** amount across the offered delivery methods. Returns exact destination minor units and the exchange rate. The example supplies no pre-execution fee, total debit, quote ID or expiry. |
| `GET /api/v1/transfers/:transactionId` | Looks up a known ID, verifies that the response refers to the same transaction and reports its provider status. A status alone cannot authorize a ledger posting. |
| `GET /api/v1/transfers` | Reads one page with the documented filters and pagination. Returns only available transaction IDs and statuses. The specification supplies no filter or documented row field for the original idempotency key. |
| `POST /api/v1/transfers` | `prepareCreateRequest` encodes the exact qualified payload and original idempotency key. The fenced sandbox worker owns the single dispatch attempt. It reconciles acknowledged amounts against an independent status read and checked wallet movement. |

Set `FINXPLOR_SANDBOX_API_KEY` in Npay’s Git-ignored `backend/.env` to the key issued for the Finxplor sandbox account. The following commands run from the Npay root. Transfer options uses two reads. The quote example prices USD 1.00 using **source minor units**.

```powershell
node --env-file=backend/.env backend/integrations/finxplorconnect/inspect.mts routes
node --env-file=backend/.env backend/integrations/finxplorconnect/inspect.mts transfer-options
node --env-file=backend/.env backend/integrations/finxplorconnect/inspect.mts quote USD PKR 100
```

The API, CLI and worker share ten read slots per rolling minute in PostgreSQL. A per-process limiter also applies. Other software outside Npay can consume the provider quota. Interactive reads run once. Scheduled reads retry transient failures within the documented local bounds. A `BUS_011` duplicate response requires reconciling the original transaction. Keep prepared request bodies private because they contain identity and beneficiary data. See the [sandbox findings](../../docs/providers/finxplor/qualification.md) and [operating instructions](../../docs/providers/finxplor/operations.md).

## Sandbox observations on 5 December 2026

The earlier HTML 404 came from the retail origin. The business documentation link identified the sandbox host. Its catalogue returned HTTP 401 JSON without a key and HTTP 200 with Npay’s sandbox key. The authenticated catalogue contained 12 rows.

| Receiving currency | Authenticated route catalogue | Indicative quote for USD 1.00 |
|---|---|---|
| BDT · Bangladesh | `COTC`, one option. bKash was absent. The provider’s country filter matched `BANGLADESH` exactly. | BDT 119.50 at 119.5 BDT/USD in the earlier quote. |
| PHP · Philippines | No PHP entry, including GCash. | The earlier USD/PHP inquiry returned HTTP 400. |
| PKR · Pakistan | `BankAccount`, two options. | PKR 275.14 at 275.1356 PKR/USD, HTTP 200. |
| INR · India | `BankAccount`, two options, and `UPI`, one option. | INR 83.62 at 83.6242 INR/USD, HTTP 200. |

The catalogue refresh covered all four currencies. Only PKR and INR needed new quote requests. Both replies also quoted methods absent from their catalogue entries. Use the catalogue to identify candidate methods and the quote to read their indicative pricing. The observations contain no binding fee or maximum debit. No transfer was submitted.

## Conditions for transfer submission

Finxplor’s example supplies the charged fee and total after creating an order. The decoder interprets those two values in the source currency as illustrated and checks that principal plus fee equals the reported total. An Npay instruction needs a binding all-in quote or enforceable debit ceiling, an exact receiving amount and a verified delivery method for its recipient. The adapter binds the selected method to the intent, quote and reconciliation evidence. Existing GCash and bKash route names retain their mobile-wallet meaning.

Before financial submission, the host must commit the selected provider, merchant, stable request reference, recipient, exact approved quote and reservation. The `takePermit` callback in `submitSandboxOnce` must atomically compare those persisted terms, current approvals and expiry and consume a single-use permit. A restart or timeout requires lookup on the original provider. Settlement or release requires deduplicated, independently verified final evidence. The active account API exposes the draft workflow above. Financial dispatch and ledger settlement for Finxplor remain unavailable.

## Outstanding partner details

- Synthetic sender and recipient fixture references suitable for the selected transfer method.
- For wallet tests, a sandbox catalogue entry or partner fixture mapping the operator and wallet details to the beneficiary fields.
- The pre-execution fee, FX price commitment and limit mechanism. The create request shown has no field for a quote reference or maximum debit.
- How to recover the provider ID from the client’s idempotency key after a lost response, including `BUS_011`, and evidence linking a final status to merchant, recipient and amounts. A list match on currency, amount or time alone is insufficient.
