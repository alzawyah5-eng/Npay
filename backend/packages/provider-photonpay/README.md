# PhotonPay connector

The direct backend connector uses PhotonPay OpenAPI v4. Operators can inspect configuration offline, read an account balance, request an indicative rate or FX quote, discover beneficiary fields, and look up a previously submitted payout. The package also implements signed sandbox contact registration, approved-contact checks, payout submission and notification verification. The API and worker originate and track approved sandbox orders in the dedicated Npay database. [Versioned PhotonPay API specification](https://api-doc.photonpay.com/data/2026-10-29_en.json) · [Npay database contract](../../../docs/backend-command-handoff.md)

## Run from the Npay root in PowerShell

```powershell
npm.cmd run photonpay -- check
node --test backend/tests/unit/photonpay.test.mjs
```

The check reads `backend/.env` locally, lists missing inputs by name and exits unsuccessfully while configuration is incomplete. The tests use an in-memory HTTP transport and generated RSA keys. Neither command uses a database or contacts PhotonPay.

Run `npm.cmd run photonpay -- sandbox-connection` to test Npay's merchant credentials before adding either route. This command contacts only the sandbox. It authenticates, checks that the main member's USD balance response matches the configured member, then requests an indicative AED/USD rate. Output contains the status of each check and a redacted error code on failure. A failed FX check can occur after successful authentication and balance access. Transfer availability for each wallet still depends on its merchant route settings.

After supplying credentials for the Npay merchant, these commands contact the selected PhotonPay environment. Balances and rates require the app credentials and expected main member ID. Wallet requirements also require the merchant signing key and an account-approved route profile.

```powershell
npm.cmd run photonpay -- balance USD
npm.cmd run photonpay -- rate AED USD
npm.cmd run photonpay -- requirements BDT_BKASH
npm.cmd run photonpay -- requirements PHP_GCASH
```

Use `quote SELL BUY BUY_MINOR YYYY-MM-DD` to request an FX price for a specific delivery date. The amount is a positive decimal integer string in the buy currency's minor units. PhotonPay determines supported pairs, dates and rates. The result includes the inquiry ID, sell and buy amounts, provider timestamp and TTL in seconds. An inquiry creates no FX trade. Use `lookup REQUEST_NO [ORDER_NO]` to query an existing payout by its original stable request number. A missing or ambiguous match returns `OUTCOME_UNKNOWN`.

To price a USD amount entered in the sandbox payout form, use `quote-sell`. This example requests a standalone USD 10.00 FX quote for today's delivery date.

```powershell
$deliveryDate = Get-Date -Format yyyy-MM-dd
npm.cmd run photonpay -- quote-sell USD PHP 1000 $deliveryDate
```

For the opposite input direction, `quote USD PHP 62954` followed by the delivery date fixes the PHP amount at 629.54. Use the returned rate only within its TTL. Both commands call the signed FX quotation endpoint. A GCash payout preview also requires route pricing and fees, which the standalone quotation does not return. [PhotonPay FX and payout API specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

On 5 December 2026, both currencies appeared in Npay's sandbox member wallet inventory and the delivery-calendar endpoint returned `enableDelivery=0` (deliverable) for that date. Both USD-entry and PHP-entry quotes returned USD 10.00 and PHP 629.54 at `62.95362825`, each with an 11-second TTL. The merchant portal showed a rate retrieval error for the GCash payout preview. Its exact cause and payout fee are unverified. The diagnostic submitted no exchange or payout.

The operator confirmed that the sandbox portal's Member ID matches Npay's configured sandbox Member ID. When the portal failed to price PHP 1,444.00, the same member's standalone FX inquiry returned USD 22.94 for that amount, valid for 11 seconds. The PHP wallet had no positive available balance. The operator captured application code `PC19312040` from the portal's `POST /wallet/payout/pre` response. Its message says that exchange-rate retrieval failed. Neither that operation nor that code appears in the published 2026-10-29 OpenAPI specification. The HTTP status and the underlying pricing failure are unknown. No payout reference or fee was returned. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

## Discover existing sandbox wallets

Run from the Npay root in PowerShell. Use the second command only when you need the exact provider contact ID in a private terminal.

```powershell
npm.cmd run photonpay -- sandbox-discovery
npm.cmd run photonpay -- sandbox-discovery --show-contact-ids
```

The command verifies the token's main merchant using its USD account, then pages through `GET /wallet/openApi/v4/recipient/list` with the configured `memberId`, `paymentType=PTW` and a fresh query `requestNo` per page. All recipient statuses and account types are included. Output contains only country, currencies, exact operator spelling, recipient status and a contact ID redacted by default. An empty successful result means the merchant had zero matching PTW contacts at query time. An inconsistent or oversized inventory causes the command to exit with an error.

Each corridor shows contacts matching its country, currency and wallet name or explicitly configured operator. Other operators appear in the inventory for manual review. `missingProfileFields` lists absent or empty required strings, or is null if the JSON cannot be parsed. `localProfileValidated` reports the existing Npay configuration check. PhotonPay's `approved` status applies to a recipient. Enabling a route requires separate merchant approval.

### Inspect GCash payout history, USD/PHP and fees

```powershell
npm.cmd run photonpay -- sandbox-discovery --gcash
```

After verifying Npay's sandbox merchant and listing its wallet contacts, the command performs three authenticated reads.

| Read | What the report establishes |
|---|---|
| `GET /wallet/openApi/v4/account/list` | Currencies on the main member's own accounts. Eligibility to fund PHP GCash payouts requires separate confirmation. |
| `GET /wallet/openApi/v4/payout/order/list` | All pages returned under the provider's default history window, with no caller-supplied date, status or funding-currency filter. A match requires PHP received and the exact ID of a current Philippine GCash contact. A conflicting order country excludes the match. PHP orders that cannot be matched are counted separately. |
| `GET /wallet/openApi/v4/exchange/rate` | The indicative selling-USD/buying-PHP rate and PhotonPay's timestamp. This is a single FX observation. |

Matching orders show their status, clearing network, funding currency (the provider's `payoutCurrency`), fee bearer, POBO flag, payment purpose and historical fee in exact major units. Null means the order supplied no recognized value. Only orders with status `Success` contribute to `valuesOnSuccessfulOrders`. A failed or refunded order stays visible with its own status. Successful historical terms do not grant current merchant approval. Account and order numbers, balances, names and wallet details are excluded.

The v4 payout request describes using the wallet operator for `clearingNetworkName` on e-wallet payouts. Its published enumeration includes PayPal and omits GCash. The order list can verify the network and fee on an existing merchant order. The recipient requirements endpoint returns contact fields, the EcoSP fee lookup concerns an existing partner payment link, and the Matrix fee endpoint reports connected-member deductions. The settlement-amount endpoint reports FX quotas. The reviewed API provides no merchant GCash route directory or wallet fee quote before submission. [PhotonPay OpenAPI specification, 2026-10-29](https://api-doc.photonpay.com/data/2026-10-29_en.json)

PhotonPay lists GCash under its public wallet payout pricing. Obtain Npay's applicable fee schedule and clearing-network value from PhotonPay before completing the profile. [PhotonPay pricing](https://www.photonpay.com/pricing)

An unavailable read is reported separately and causes a nonzero exit. A merchant or account-owner mismatch stops discovery. A successful empty order list yields zero historical observations. A malformed route object sets `routeConfigReadable` to false. Discovery uses the existing route-approval checks for reporting and never writes a profile.

The reviewed v4 specification contains recipient listing, field requirements for a specified wallet, and payout-order lookup. It documents no endpoint for enumerating merchant-enabled payout routes or clearing networks. The recipient-list schema enumerates PayPal as its operator example/value. The public product guide names GCash and bKash and directs merchants to their account manager for first-time wallet configuration. Use the merchant-specific payout operator and clearing network confirmed by PhotonPay. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json) · [PhotonPay payout guide](https://www.photonpay.com/uk/helps/article/ano2061791637008297984)

### Npay sandbox GCash test authorization, 5 December 2026

The project owner authorized one sandbox GCash payout using synthetic recipient data after the existing route, maker/checker and reservation checks pass. The authorization is recorded here. The sandbox route's `approvalRef` identifies the merchant route approval on file. Npay binds it to the reserved instruction and compares it before dispatch. PhotonPay's payout request has no such field. The owner's test authorization is separate from the merchant approval and the approval of a specific instruction.

At 10:07 UTC, the authenticated sandbox returned one approved Philippine GCash recipient in PHP, a member-bound USD account and an indicative USD/PHP rate of `62.95362825`. The order-list response contained zero orders and the approved recipient supplied no payout network, fee bearer, POBO policy or purpose. Its status did not establish that its details were synthetic. The sandbox draft already contained the matching member, sandbox environment, USD funding selection and observed operator `GCash`. Dispatch remains disabled. No order was submitted.

The operator's sandbox **Settings center → Product Pricing → Payout** screenshot showed one rule under **Payout by member subject name**. Its clearing network was `SWIFT`, its fee-bearer cell displayed `SHARE,SHARE`, and its price was USD 2. The footer stated a standard USD 1 fee for transactions outside the listed rules. The screen showed no GCash-specific rule. Applying the fallback to a particular GCash order, mapping its fee bearer and diagnosing `PC19312040` all remain unverified.

| Sandbox profile field | Evidence needed to complete the profile |
|---|---|
| `approvalRef` | The Npay reference for the account-specific sandbox route approval document. There is no PhotonPay API field or portal input with this name. |
| `clearingNetworkName` | The literal public v4 payout value configured for this sandbox member's GCash route. The specification describes using the e-wallet operator, but its network enum omits both `GCash` and `GLOBAL_GCash`. |
| `feeBorneType` | The fee option permitted and selected for this test. The payout API defines `SHARE` and `OUR`. |
| `usePobo` | Whether this route uses POBO (`Y`) or non-POBO (`N`). The API requires a selection for a digital-wallet recipient. |
| `paymentPurpose` | This Npay workflow accepts `other_payout` after merchant confirmation. The API defines it as “Other payments” and has no dedicated sandbox-test purpose. |

In the **sandbox merchant portal**, open **Payouts → Single Payout → Select recipient (E-Wallet)**. Inspect the review page for a known synthetic GCash contact with USD funding and PHP receipt. Record the fee bearer, payer-name option and available purpose if displayed. Leave the payout unsubmitted so the API remains the only submitter. The portal guide assigns first-time e-wallet setup to the account manager. If the screen only displays a wallet label, use the account-specific sandbox activation record for the exact API network and policy mapping. No public self-service screen for those API codes was found. Keep the recipient's name, number and credentials out of the record. [Payout API schema](https://api-doc.photonpay.com/data/2026-10-29_en.json) · [PhotonPay portal guide](https://www.photonpay.com/helps/article/ano1683385162555076608)

PhotonPay publishes a dedicated UAT merchant sign-in page. On 5 December 2026, its hostname resolved from the Npay machine, but a direct TCP connection to port 443 timed out before login. The guide describes separate IP allowlisting for the UAT merchant portal. The network check cannot determine the cause of the timeout. On the same machine the sandbox API accepted a member-scoped payout-history query from 1 January 2023 through 5 December 2026 at 10:24 UTC and returned zero orders. [UAT sign-in](https://vip1.uat.photontech.cc/account/login) · [PhotonPay integration guide](https://www.photonpay.com/helps/article/ano1683424004985204736)

If the single-payout preview omits policy choices, the portal guide also documents **Payouts → Batch Payouts → Upload via Excel file → Download Template**. Inspect the scenario selector for a Philippine e-wallet and available purposes before entering any recipient data. This checks options visible to the account. A portal label alone does not establish the API network code. [PhotonPay portal guide](https://www.photonpay.com/helps/article/ano1683385162555076608)

Once a sandbox order exists, run `npm.cmd run photonpay -- lookup REQUEST_NO PAYOUT_ORDER_NO` with its own references. The read-only result includes `providerStatus`, `fee`, `received` and the provider's order `tradeRate` as a decimal string. An absent or invalid rate is reported as `null`. A pending order can carry pricing data before its status is final.

## Merchant configuration

### Connect Npay's production merchant

Fill the **PhotonPay production merchant** section of `backend/.env`. The USD balance read uses only `PHOTONPAY_PRODUCTION_APP_ID`, `PHOTONPAY_PRODUCTION_APP_SECRET` and `PHOTONPAY_PRODUCTION_MEMBER_ID`. Use Npay's production developer credentials and main member ID. Keep keys on the backend. Run from the Npay root in PowerShell.

After the merchant's production API permissions change, `npm.cmd run photonpay -- production-gcash-discovery` checks signed PhotonWallet status, member-bound USD balance, approved GCash recipient count, and the indicative USD/PHP rate in order. It uses the production merchant signing key for wallet status and stops at the first failed check. Its output excludes recipient identifiers. Payout pricing and release require separate verification.

```powershell
npm.cmd run photonpay -- production-check
npm.cmd run photonpay -- production-readiness
npm.cmd run photonpay -- production-balance
```

The check runs offline and names missing settings. The balance command authenticates with PhotonPay's production API, verifies the member on the USD account response and prints the exact available amount in minor units with the observation time. These commands ignore the sandbox credential fields. [PhotonPay API reference](https://api-doc.photonpay.com/?lang=en)

For payout setup, fill `PHOTONPAY_PRODUCTION_RSA_PRIVATE_KEY_PATH` with a backend-relative path under `private/` for the registered production PKCS#8 signing key, and `PHOTONPAY_PRODUCTION_PUBLIC_KEY` with PhotonPay's production verification key. Set `PHOTONPAY_PRODUCTION_TERMS_PATH` to the private document covering Npay's approved use, corridors, sender data, funding, fees and FX. The offline check reports file presence. Commercial approval requires reviewing the document.

In `PHOTONPAY_PRODUCTION_ROUTES_JSON`, fill only an approved corridor with the exact production member ID and values from that agreement. Keep the single quotes around the multiline JSON. After configuring a route, run `npm.cmd run photonpay -- production-requirements PHP_GCASH` or use `BDT_BKASH`. This reads the required beneficiary fields for the configured profile. A local profile match and a successful field inquiry establish neither a firm payout price nor production release approval. The local mobile API and worker continue to enforce their existing dispatch limits. [Npay production release gates](../../docs/06-security-and-release-gates.md)

**Merchant-admin check for `union-oauth2-self:29509`.** In the production portal, open **Settings Center → File & Resource Downloads → Agreement Document**. PhotonPay’s guide calls the section **Compliance & Resources**. Look for a schedule naming Npay, the production wallet API and the applicable payout services. If present, review its scope and retain it privately. An agreement can establish what was contracted. A successful member-bound API response establishes what the gateway currently permits. [PhotonPay Settings Center](https://www.photonpay.com/uk/helps/article/ano2061791637364813824)

**Permission Settings → Roles** controls portal users. The published API exposes a wallet status inquiry and a separate connected-member withdrawal permission inquiry. I found no documented operation for granting wallet API access to the calling merchant application. PhotonPay assigns first-time e-wallet payout configuration to the account manager. If you have evidence that the production wallet API entitlement has changed, run `npm.cmd run photonpay -- production-balance` once to check the previously denied USD read. A further `29509` leaves access unresolved. [Permission Settings](https://www.photonpay.com/uk/helps/article/ano2061791637582917632) · [OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json) · [Global payouts guide](https://www.photonpay.com/helps/article/ano1683385162555076608)

| Setting | Source and use |
|---|---|
| `PHOTONPAY_ENV` | `sandbox` or `production`. The connector selects the official HTTPS origin, sends credentials directly, rejects redirects and bounds response size and duration. |
| `PHOTONPAY_APP_ID`, `PHOTONPAY_APP_SECRET` | App credentials issued to Npay for the selected environment. The access token stays in process memory until refresh. |
| `PHOTONPAY_MEMBER_ID` | Npay's confirmed main member ID as a decimal string. The connector compares it to provider responses. An email address cannot establish this binding. |
| `PHOTONPAY_RSA_PRIVATE_KEY_PATH` | Path under `backend/`, relative to that directory or absolute within it. Prefer a file in ignored `backend/private/`. An inline `PHOTONPAY_RSA_PRIVATE_KEY` is an alternative. Use the registered merchant PKCS#8 RSA key. |
| `PHOTONPAY_PUBLIC_KEY` | Sandbox platform verification key, in SPKI PEM or Base64 DER. All merchant signing keys require 2048 bits or more. Production platform verification has a separate fingerprint and security-approval policy. |

The production verification worker, administrator alert interface, approval procedure and residual risks are documented in the [production verification guide](../../docs/photonpay-production-verification.md).
| `PHOTONPAY_ROUTES_JSON` | A private JSON object with one entry per documented account approval, keyed by `BDT_BKASH` or `PHP_GCASH`. Omit an unconfirmed entry. |

In `backend/.env`, use `PHOTONPAY_ROUTES_JSON='{}'` for an empty configuration. For a multiline draft, put the opening single quote immediately before the first brace and the closing single quote immediately after the last brace. Keep JSON keys and string values double-quoted. This example leaves both routes disabled.

```dotenv
PHOTONPAY_ROUTES_JSON='{
  "PHP_GCASH": {}
}'
```

`npm.cmd run photonpay -- check` validates the saved file offline. With no approved routes, its nonzero readiness exit is expected. `routeConfigReadable` describes the top-level JSON object. `ONLY_OPENING_BRACE_LOADED` usually means a multiline value was left unquoted. A readable draft reports the missing fields for each route. A populated field records a local setting and still needs merchant confirmation.

For each entry, record the exact `memberId` string, `environment`, `approvalRef` identifying the merchant approval document, `digitalWalletOperator`, `clearingNetworkName`, `fundingCurrency`, `feeBorneType` and `usePobo`. This connector requires explicit confirmation of the `other_payout` purpose for consumer remittance. Treat each profile as private operator configuration. Obtain the operator and network values from the account approval. Public contact examples specify PayPal and do not establish the bKash or GCash API codes. [PhotonPay API reference](https://api-doc.photonpay.com/?lang=en)

| Npay route | Target recipient | Funding currencies accepted by Npay's profile validator |
|---|---|---|
| `BDT_BKASH` | Bangladesh, BDT | USD |
| `PHP_GCASH` | Philippines, PHP | USD or EUR |

The customer pays AED. Each route binds the provider debit currency separately. The guide labels its currency columns as SWIFT and local bank payouts and lists wallet brands in a separate column. Obtain Npay's eligible wallet funding currency, pricing and FX terms for each corridor from PhotonPay. An operator balance observation has no effect on agent spending capacity. [PhotonPay wallet payout guide](https://www.photonpay.com/uk/helps/article/ano2061791637008297984)

The relay URLs and secrets, master-account email, device IP and token-storage key are unused by this direct protocol. Merchant IP allowlisting, when required, belongs in the merchant portal for Npay's actual egress address. Existing `NPAY_*` application and database settings still configure the API, worker, cryptography and dedicated database roles.

If contact registration times out, use `contact-status ROUTE REGISTRATION_NO` with the original reference. Only an unambiguous provider record can confirm registration. A contact under review cannot receive a payout.

## Dispatch and recovery

1. Load the bound member, corridor, approved purpose and fee policy. `registerBeneficiary` obtains the current field requirements, checks for a matching profile and submits validated wallet fields to the sandbox. It returns a contact reference. Routes requiring supplementary documents need a separate approved collection workflow.
2. `submitReservedPayout` takes a stable payout request number, recipient registration number and contact ID, member and approval references, route, currencies, recipient minor units, maximum funding debit in minor units and UTC expiry. It checks the current balance and the provider contact's approval, route, currency and operator. It signs the exact submitted bytes and preserves 64-bit IDs. The backend must supply an already reserved, approved instruction.
3. Once a payout request may have reached PhotonPay, an interrupted, rejected or inconsistent response yields `OUTCOME_UNKNOWN` with its original reference. A matching response yields `ACCEPTED`. Call `lookupPayout` on recovery. Persist the request and outcome before choosing the next operation. A verified payout notification yields a lookup reference and a content digest. A provider status by itself cannot authorize a reserve release, refund or journal.
4. The payout endpoint accepts a target receive amount. The response exposes provider principal and fees. The adapter compares them to the approved debit ceiling after submission. Enforcing a guaranteed maximum *before* payment depends on the merchant's locked FX and fee terms. The production dispatch path is disabled.

## Sandbox transfer API

Run these commands in PowerShell from the Npay root. The binding command reads the merchant from the private environment and binds it to the sole organization. For a multi-organization database, pass the intended organization UUID as its argument. Repeating the same binding is safe.

```powershell
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run photonpay:bind-sandbox
npm.cmd run db:verify
npm.cmd run build:backend
npm.cmd run db:test:sandbox
npm.cmd run photonpay -- sandbox-connection
```

Once an approved route is configured, restart the API and worker to load it. Run `npm.cmd run dev:api` and `npm.cmd run dev:worker` in separate terminals. Both services run in the foreground. Use an active Npay bearer session for each actor. Finance sessions require recent MFA. The local issuer accepts verified operator passkeys and issues sandbox-scoped sessions. Run `npm.cmd run auth:invite` to enroll an existing membership. Customers have no application login. [Local operator sign-in](../../../docs/local-operator-sign-in.md)

Use an existing approved PhotonPay sandbox contact, or retrieve the wallet field requirements and register a sandbox test contact. Supply only PhotonPay test wallet data through standard input. Keep the registration reference for status checks. After an ambiguous registration, query that reference before taking further action.

```powershell
npm.cmd run photonpay -- requirements BDT_BKASH
Get-Content -Raw backend/private/sandbox-contact.json | npm.cmd run photonpay -- register-sandbox-contact BDT_BKASH $registrationRef
npm.cmd run photonpay -- contact-status BDT_BKASH $registrationRef
```

All paths below start at `http://127.0.0.1:4100/v1`. Send JSON and an `Idempotency-Key` of 8 to 128 allowed characters on each POST. Reuse the same key and body for a retry. The API returns the instruction UUID as `id`. Use that same UUID for status, approval, cancellation and review. Money uses decimal integer strings and timestamps use UTC.

| Actor and operation | Request and durable result |
|---|---|
| Maker · POST /treasury/sandbox-instructions | Supply beneficiaryId, route, sendAmount, registrationNo, contactId, maxFundingDebit, expiresAt and sandboxPaymentRef. Use an existing eligible beneficiary, the approved sandbox contact for that beneficiary and the funding currency in the merchant profile. Npay binds the beneficiary revision, KYC case, active pricing policy, precise payment reference digest, route configuration and quote terms. |
| Maker, checker or assigned agent · GET /sandbox/transfers/{id} | Read termsDigest, beneficiary and contact references, AED send amount and fee, recipient amount, maximum provider debit, expiry and status. The provider reference and observed funding/fee amounts appear as the order progresses. |
| Independent checker · POST /treasury/sandbox-instructions/{id}/approve | Compare the terms to the sandbox payment and intended recipient. Supply termsDigest and the matching sandboxPaymentRef. This is an explicit sandbox attestation. |
| Assigned agent · POST /transfers | Supply sandboxInstructionId, termsDigest and sandboxConsentRef. The database checks current eligibility and capacity limits, reserves the sandbox instruction and generates one provider request number. |
| Assigned agent · POST /sandbox/transfers/{id}/cancel | Send an empty JSON object. Cancellation succeeds before a worker obtains the single-use submission permit. Expired unarmed reservations also close when the worker runs. |
| Independent checker · POST /treasury/sandbox-instructions/{id}/recheck | Send an empty JSON object on an order in REVIEW. The worker queries the existing order again. All original evidence stays available. |

Example request body for the maker, with illustrative identifiers and amounts. Replace the beneficiary, approved contact, test payment reference, amount, ceiling and UTC expiry with the values for the intended sandbox transfer.

```json
{"beneficiaryId":"00000000-0000-4000-8000-000000000001","route":"BDT_BKASH","sendAmount":{"currency":"AED","amountMinor":"1000"},"registrationNo":"sandbox-contact-reference","contactId":"123","maxFundingDebit":{"currency":"USD","amountMinor":"350"},"expiresAt":"2030-01-01T12:00:00.000Z","sandboxPaymentRef":"sandbox-payment-reference"}
```

Set expiry within the next 24 hours. For GCash, use PHP_GCASH and that contact's registered route. Npay calculates the customer quote from its approved local pricing policy. The provider reports the actual sandbox funding debit and fee. The worker submits the recipient amount. A guaranteed execution-time FX price and maximum charge require merchant-supported locked pricing. Sandbox orders never post cash, commission or agent-capacity journals.

### Transaction and recovery contract

The API role can execute prepare_sandbox_instruction, approve_sandbox_instruction, submit_sandbox_transfer, read_sandbox_transfer and manage_sandbox_transfer in npay_private. The worker role can execute expire_sandbox_reservations, claim_sandbox_transfer, arm_sandbox_submission and record_sandbox_result. The sandbox tables are private, use forced row security and expose no direct runtime write grants. The catalog specifies parameter types and exact signatures. [Database catalog](../../../docs/database-dictionary.md)

Npay serializes conflicting orders under the organization lock and locks the affected order before changing it. The worker commits a claim, reads the sandbox merchant balance and contact, and obtains a single-use database permit immediately before the signed POST. The permit binds the balance currency, provider timestamp, local observation time and available minor units. The lease lasts 90 seconds. After arming, any expired lease or ambiguous response permits only lookup by the original request. While a debit is pending, unknown or in review, another order using the same merchant and funding currency waits. A pre-submit transient failure can retry after 30 seconds. A verified pre-submit rejection cancels an unarmed order. A stale worker result is recorded without superseding the current decision.

COMPLETED requires a matching authenticated order lookup with Success, expected beneficiary contact and network, exact recipient currency/amount, funding currency, and principal plus fee within the approved ceiling. Fee or route discrepancies and negative outcomes go to REVIEW. An uncertain order keeps its reference. Later refunds and reversals require separate evidence and accounting. This implementation provides polling and deliberate review. Public callback hosting, collection of real customer payments, live FX execution and live payout settlement remain separate work.

A missing merchant route returns HTTP 409 SANDBOX_ROUTE_UNCONFIGURED. Invalid sessions return 401, denied roles 403, inaccessible resources 404 and changed idempotent requests 409. State, evidence and limit conflicts return 409. Tests use only npay_local and temporary rolled-back instructions. For the current API field names and response schemas, see the generated contract. [OpenAPI](../contracts/openapi.json)

PhotonPay documents payoutRequestNo as the original order request filter. The order list can omit the original request number in its response. Recovery requires a unique merchant-scoped match, verifies any echoed request or previously known order number, and compares the provider evidence to the reserved terms. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)
