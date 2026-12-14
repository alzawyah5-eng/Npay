# Finxplor transfer API contracts supplied to Npay on 7 December 2026

The project owner supplied the following reference and examples. The create payload is illustrative. Merchant observations are recorded separately in qualification.md.

# 4. API 01 — Get Transfer Quote

## Endpoint

```http
POST /api/v1/transfers/quote
```

### Description

Get quotes for a transfer across all delivery methods without executing it.

### Request headers

| Name | Required |
|---|---|
| x-api-key | Yes |
| Content-Type: application/json | Yes |

### Request parameters

| Field | Type | Required | Example |
|---|---|---|---|
| currencyPair | string | Yes | USD/INR |
| amount | number | Yes | 500 |

### Request example

```json
{
  "currencyPair": "USD/INR",
  "amount": 500
}
```

### Official response example

```json
{
  "success": true,
  "data": {
    "currencyPair": "USD/INR",
    "sourceAmount": 500,
    "sourceCurrency": "USD",
    "destinationCurrency": "INR",
    "quotes": [
      {
        "deliveryMethod": "BankAccount",
        "exchangeRate": 83.7942,
        "destinationAmount": 41897.1
      },
      {
        "deliveryMethod": "Mobile Wallet",
        "exchangeRate": 83.7942,
        "destinationAmount": 41897.1
      },
      {
        "deliveryMethod": "COTC",
        "exchangeRate": 83.7942,
        "destinationAmount": 41897.1
      },
      {
        "deliveryMethod": "UPI",
        "exchangeRate": 83.7942,
        "destinationAmount": 41897.1
      }
    ]
  }
}
```

### Implementation requirements

Implement a provider quotation function that:

- Validates currency pair and positive amount.
- Retrieves quotes for available delivery methods.
- Validates response schemas and currency consistency.
- Preserves exact provider rate precision.
- Stores quotation observations securely.
- Allows selection of an eligible delivery method.
- Rejects malformed or inconsistent responses.
- Records the time when the quote was retrieved.
- Supports internal Npay quotation identifiers.
- Distinguishes Npay quote IDs from provider-issued quote IDs.
- Applies an approved local quotation freshness policy.
- Separates provider pricing from Npay customer pricing.

### Critical limitation

The supplied quotation response does not contain:

- A binding quote ID.
- A rate lock.
- Quote expiry.
- Transaction fee.
- Total wallet debit.
- Maximum debit guarantee.

Treat this quotation as indicative.

Do not represent it as a guaranteed executable quotation.

---

# 5. API 02 — Create Transfer

## Endpoint

```http
POST /api/v1/transfers
```

### Description

Create and execute a money transfer in a single API call.

This is a financial execution endpoint, not a transfer preparation endpoint.

### Request headers

| Name | Required |
|---|---|
| x-api-key | Yes |
| Content-Type: application/json | Yes |

### Main request parameters

| Field | Type | Required |
|---|---|---|
| currencyPair | string | Yes |
| amount | number | Yes |
| deliveryMethod | string | Yes |
| remittancePurpose | string | Yes |
| sender | object | Yes |
| beneficiary | object | Yes |
| idempotencyKey | string | Yes |

### Delivery methods shown in the supplied documentation

- BankAccount
- Mobile Wallet
- COTC
- UPI

Actual route availability must be obtained from the authenticated merchant account.

### Remittance purpose examples

- Education
- Family Support
- Medical

These are documented examples, not a complete verified enumeration.

### Sender object

All the following sender fields are documented as required.

| Field | Type | Required |
|---|---|---|
| firstName | string | Yes |
| lastName | string | Yes |
| email | string | Yes |
| phone | string | Yes |
| phoneCode | string | Yes |
| dateOfBirth | string | Yes |
| address | string | Yes |
| city | string | Yes |
| state | string | Yes |
| postcode | string | Yes |
| country | string | Yes |
| countryCodeIso2 | string | Yes |
| countryCodeIso3 | string | Yes |
| idType | string | Yes |
| idNumber | string | Yes |
| idIssueDate | string | Yes |
| idExpiryDate | string | Yes |

ID issue and expiry dates use YYYY-MM-DD.

Confirm accepted ID types, date-of-birth formatting, country-specific rules and phone number formats with Finxplor.

### Beneficiary object

| Field | Type | Required |
|---|---|---|
| firstName | string | Yes |
| lastName | string | Yes |
| email | string | No |
| phone | string | Yes |
| phoneCode | string | Yes |
| accountNumber | string | Yes |
| bankName | string | Yes |
| branchCode | string | No |
| address | string | Yes |
| city | string | Yes |
| state | string | No |
| postcode | string | No |
| country | string | Yes |
| countryCodeIso2 | string | Yes |
| countryCodeIso3 | string | Yes |

The documented beneficiary schema appears oriented toward bank transfers. Do not assume the same fields are appropriate for COTC, mobile wallet or UPI.

Obtain the route-specific field requirements before enabling those methods.

### Illustrative request example

The following payload is constructed from the documented request schema. It contains placeholders and is not an approved executable sandbox request.

```json
{
  "currencyPair": "USD/INR",
  "amount": 500,
  "deliveryMethod": "BankAccount",
  "remittancePurpose": "Family Support",
  "sender": {
    "firstName": "<TEST_FIRST_NAME>",
    "lastName": "<TEST_LAST_NAME>",
    "email": "sender@example.invalid",
    "phone": "<APPROVED_TEST_PHONE>",
    "phoneCode": "+971",
    "dateOfBirth": "<APPROVED_TEST_DOB>",
    "address": "<TEST_ADDRESS>",
    "city": "Dubai",
    "state": "Dubai",
    "postcode": "<APPROVED_TEST_POSTCODE>",
    "country": "United Arab Emirates",
    "countryCodeIso2": "AE",
    "countryCodeIso3": "ARE",
    "idType": "<APPROVED_ID_TYPE>",
    "idNumber": "<APPROVED_TEST_ID>",
    "idIssueDate": "<YYYY-MM-DD>",
    "idExpiryDate": "<YYYY-MM-DD>"
  },
  "beneficiary": {
    "firstName": "<TEST_FIRST_NAME>",
    "lastName": "<TEST_LAST_NAME>",
    "email": "beneficiary@example.invalid",
    "phone": "<APPROVED_TEST_PHONE>",
    "phoneCode": "+91",
    "accountNumber": "<APPROVED_TEST_ACCOUNT>",
    "bankName": "<APPROVED_TEST_BANK>",
    "branchCode": "<APPROVED_BRANCH_CODE>",
    "address": "<TEST_ADDRESS>",
    "city": "<TEST_CITY>",
    "state": "<TEST_STATE>",
    "postcode": "<TEST_POSTCODE>",
    "country": "India",
    "countryCodeIso2": "IN",
    "countryCodeIso3": "IND"
  },
  "idempotencyKey": "unique-client-ref-123"
}
```

The example does not establish that UAE sender details, USD funding or this corridor are enabled for the Npay merchant.

### Official response example

```json
{
  "success": true,
  "message": "Transfer created successfully",
  "resourceId": "TXN-abc123...",
  "data": {
    "transactionId": "TXN-abc123...",
    "status": "Processing",
    "quote": {
      "currencyPair": "USD/INR",
      "exchangeRate": 83.25,
      "sourceAmount": 500,
      "destinationAmount": 41625,
      "transactionFee": 5,
      "totalClientPays": 505
    },
    "sender": {
      "id": "...",
      "name": "John Doe"
    },
    "beneficiary": {
      "id": "...",
      "name": "Jane Smith"
    },
    "wallet": {
      "previousBalance": 1000,
      "currentBalance": 495
    }
  }
}
```

### Financial interpretation of the example

```text
Source amount:       500 USD
Exchange rate:       83.25 INR/USD
Receiving amount:    41,625 INR
Transaction fee:     5 USD
Total provider debit:505 USD

Previous wallet:     1,000 USD
Current wallet:      495 USD
Wallet deduction:    505 USD
```

The example is internally consistent:

```text
500 × 83.25 = 41,625 INR

500 + 5 = 505 USD

1,000 - 505 = 495 USD
```

The example implies a fee of 1%, but this is not a confirmed universal pricing rule.

Do not hardcode a 1% provider fee.

### Implementation requirements

Prepare the transfer request builder, financial execution interface and mocked transport.

Validate:

- Provider account eligibility.
- Supported currency pair.
- Approved delivery method.
- Verified sender KYC.
- Approved beneficiary revision.
- Remittance purpose.
- Available provider funds.
- Agent capacity.
- Transaction limits.
- Customer approval.
- Maker-checker authorization where required.
- Stable idempotency key.
- Quote freshness.
- Financial execution safeguards.
- Compliance requirements.

Persist the provider transaction ID and resource ID.

Validate their consistency when both are returned.

Record:

- Source amount.
- Actual exchange rate.
- Destination amount.
- Transaction fee.
- Total client pays.
- Previous wallet balance.
- Current wallet balance.
- Provider status.
- Provider transaction reference.
- Submission and response timestamps.

Compare the provider wallet deduction against totalClientPays.

If financial values do not reconcile, move the transaction into manual review.

Never automatically resubmit a transfer because the response contains an unexpected amount, fee or status.

### Critical execution limitation

The supplied create request does not contain:

- quoteId.
- Locked exchange rate.
- Expected destination amount.
- Maximum total debit.
- Maximum fee.
- Minimum receiving amount.

The operation executes immediately and first reports the actual fee afterward.

Keep actual financial submission disabled until an enforceable pre-execution pricing and debit safeguard is documented and verified.

---

# 6. API 03 — Get Payout Routes

## Endpoint

```http
GET /api/v1/transfers/payout-routes
```

### Description

Get available payout routes for countries.

### Query parameters

| Field | Type | Required |
|---|---|---|
| country | string | No |
| currency | string | No |

### Request examples

```http
GET /api/v1/transfers/payout-routes
```

```http
GET /api/v1/transfers/payout-routes?country=India&currency=INR
```

Use the second example only after confirming the accepted country parameter representation.

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": {
    "payoutRoutes": [
      {
        "country": "India",
        "currency": "INR",
        "payoutTypes": {
          "BankAccount": [],
          "Mobile Wallet": []
        }
      }
    ]
  }
}
```

### Implementation requirements

- Retrieve account-specific payout routes.
- Maintain a provider-specific payout route registry.
- Support country and currency filtering.
- Preserve exact provider delivery-method values.
- Do not confuse internal route identifiers with provider values.
- Store route observations and retrieval timestamps.
- Validate route eligibility before presenting it to an agent.
- Revalidate the route before admitting a transfer.
- Detect route removal or configuration changes.
- Fail closed when route availability is ambiguous.
- Preserve unknown provider fields securely where necessary for investigation.

### Important limitations

Empty payoutTypes arrays do not establish available banks, operators, wallet networks or beneficiary field requirements.

COTC and UPI appear in the quote example but not in this payout-route example.

Do not conclude that COTC or UPI are enabled for Npay solely because they appear in quotation documentation.

---

# 7. API 04 — Get Transfer Status

## Endpoint

```http
GET /api/v1/transfers/:transactionId
```

### Description

Get the current status of a transfer.

### Path parameters

| Field | Type | Required |
|---|---|---|
| transactionId | string | Yes |

### Request example

```http
GET /api/v1/transfers/TXN-abc123...
```

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": {
    "transaction": {
      "transactionId": "TXN-abc123...",
      "status": "Completed",
      "quote": {},
      "sender": {},
      "beneficiary": {},
      "createdAt": "2025-11-14T10:00:00Z"
    }
  }
}
```

### Implementation requirements

- Retrieve status using the original provider transaction ID.
- Validate the returned transaction ID against the requested transaction.
- Store the original provider status.
- Maintain a durable status history.
- Implement bounded status polling.
- Apply backoff and jitter.
- Respect provider rate limits.
- Recover pending transactions after application restarts.
- Protect status updates against concurrent workers.
- Prevent older observations from overwriting newer authoritative results.
- Encrypt or redact sensitive response fields.
- Reject malformed responses.
- Escalate contradictory observations.

### Documented provider statuses observed in examples

- Processing
- Completed

Do not invent other Finxplor status values or assume that these two values constitute the complete status model.

Obtain the official status enumeration, terminal state definitions, reversal behavior and settlement semantics.

A Completed status alone must not create an unverified refund, commission, settlement or wallet journal.

---

# 8. API 05 — List Transfers

## Endpoint

```http
GET /api/v1/transfers
```

### Description

List transfers with optional filtering.

### Query parameters

| Field | Type | Required | Default |
|---|---|---|---|
| page | number | No | 1 |
| limit | number | No | 50 |
| status | string | No | Not specified |
| startDate | string | No | Not specified |
| endDate | string | No | Not specified |
| currencyPair | string | No | Not specified |

startDate and endDate are ISO date values.

### Request example

```http
GET /api/v1/transfers?page=1&limit=50&currencyPair=USD%2FINR
```

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 150,
    "totalPages": 3,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

### Implementation requirements

- Support pagination.
- Support documented date, status and currency-pair filters.
- Retrieve transfer history for reconciliation.
- Implement bounded page traversal.
- Detect repeated pages and inconsistent pagination.
- Prevent infinite loops.
- Record synchronization checkpoints.
- Prevent duplicate reconciliation records.
- Use background workers for scheduled reconciliation.
- Preserve tenant and provider-account scope.
- Treat empty pages with contradictory pagination as an anomaly.
- Prevent incomplete scans from being treated as complete.

### Critical limitation

The response example contains an empty data array despite reporting 150 total records.

The transfer list-item schema is not supplied.

Implement validated pagination and a conservative response envelope reader. Do not invent list-item fields or mark transfers as reconciled based on undocumented properties.

Do not assume the endpoint supports lookup by idempotency key.

---

# 9. API 06 — Get Wallet Balance

## Endpoint

```http
GET /api/v1/wallet/balance
```

### Description

Get wallet balance with limits and current rate-limit status.

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": {
    "wallet": {
      "balance": 1500,
      "availableBalance": 1450,
      "currency": "USD",
      "status": "active",
      "holds": [],
      "limits": {
        "daily": 10000,
        "monthly": 50000,
        "perTransaction": 5000
      },
      "rateLimits": {
        "transfers": {
          "current": {
            "minute": 2,
            "hour": 15,
            "day": 45
          }
        },
        "giftcards": {
          "current": {
            "minute": 5,
            "hour": 30,
            "day": 120
          }
        },
        "utilities": {
          "current": {
            "minute": 10,
            "hour": 80,
            "day": 500
          }
        }
      }
    }
  }
}
```

### Documented rate limit

```text
100 requests/minute
```

Confirm whether this limit applies to the wallet endpoint alone, the merchant API key or the broader provider API.

### Implementation requirements

- Retrieve provider wallet balance.
- Retrieve available balance.
- Validate wallet currency and status.
- Retrieve daily, monthly and per-transaction limits.
- Record wallet snapshots.
- Display last successful synchronization time.
- Apply internal exposure limits.
- Check available funds before execution admission.
- Reject inactive or unrecognized wallet states.
- Prevent concurrent local transfers from oversubscribing available funds.
- Apply conservative rate limiting until provider rules are fully confirmed.
- Implement low-balance alerts through existing Npay infrastructure.
- Reconcile provider and internal financial records.

### Important distinction

The provider wallet balance and Npay agent wallet are different financial concepts.

Never treat provider availableBalance as an individual agent's available balance.

Do not assume:

- balance minus availableBalance represents a specific hold type.
- daily and monthly limits represent remaining allowance.
- rateLimits.current represents remaining request capacity.
- perTransaction is a maximum debit specified by Npay.
- A successful wallet balance check guarantees funds remain available during execution.

Keep these semantics marked unverified unless confirmed by Finxplor.

---

# 10. API 07 — Get Exchange Rates

## Endpoint

```http
GET /api/v1/exchange-rates
```

### Description

Get exchange rate for a currency pair.

### Query parameters

| Field | Type | Required |
|---|---|---|
| currencyPair | string | Yes |

### Request example

```http
GET /api/v1/exchange-rates?currencyPair=USD%2FINR
```

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": {
    "rate": {
      "currencyPair": "USD/INR",
      "exchangeRate": 83.25,
      "masterRate": {
        "buy": 83.1,
        "sell": 83.3
      },
      "margin": -0.05,
      "effectiveFrom": "2025-11-14T00:00:00Z",
      "validUntil": "2025-11-14T23:59:59Z"
    }
  }
}
```

### Implementation requirements

Store the following fields:

- Currency pair.
- Exchange rate.
- Master buy rate.
- Master sell rate.
- Provider margin.
- Effective-from timestamp.
- Valid-until timestamp.
- Observation timestamp.
- Provider account reference.

Implement:

- Exact decimal handling.
- UTC timestamp validation.
- Rate expiry validation.
- Future-effective-rate rejection.
- Malformed rate rejection.
- Nonpositive rate rejection.
- Currency-pair consistency validation.
- Rate history.
- Immutable pricing evidence.
- Configurable rate freshness.
- Npay customer pricing through approved pricing policies.

### Critical limitation

validUntil is a documented rate validity timestamp.

It is not proof that the same exchange rate is contractually guaranteed when POST /api/v1/transfers executes.

Do not assume a rate lock.

Do not derive a universal formula for the margin field from the single example.

Keep Finxplor's reported margin separate from Npay's own margin.

---

# 11. API 08 — Get Supported Currencies

## Endpoint

```http
GET /api/v1/currencies
```

### Description

Get all supported currencies and currency pairs.

### Authentication

```http
x-api-key: <API_KEY>
```

### Official response example

```json
{
  "success": true,
  "data": {
    "currencies": [
      "EUR",
      "GBP",
      "INR",
      "NGN",
      "USD"
    ],
    "currencyPairs": [
      "USD/EUR",
      "USD/GBP",
      "USD/INR",
      "USD/NGN"
    ],
    "groupedPairs": {
      "USD": [
        "EUR",
        "GBP",
        "INR",
        "NGN"
      ]
    },
    "permittedCurrencies": [
      "EUR",
      "GBP",
      "INR",
      "USD"
    ],
    "permittedCountries": [
      "India",
      "Nigeria",
      "United Kingdom",
      "United States"
    ]
  }
}
```

### Implementation requirements

- Discover provider-supported currencies.
- Discover currency pairs.
- Discover grouped pairs.
- Discover permitted currencies.
- Discover permitted countries.
- Store account-specific entitlement observations.
- Compare advertised capability against merchant permission.
- Detect discrepancies.
- Expose only approved and verified corridors to agents.
- Automatically suspend local route eligibility when verified entitlements are removed.
- Require authorized configuration before enabling newly discovered corridors.

### Important observations

NGN appears in currencies and currencyPairs but not in permittedCurrencies.

Do not automatically enable USD/NGN.

AED, BDT and PHP are absent from this example.

This does not prove they are globally unsupported by Finxplor. Retrieve the authenticated merchant-specific response.

Npay's existing BDT and PHP routes through PhotonPay must remain independent.

An earlier NukhbaPay sandbox test returned HTTP 400 with BUS_014 for AED/INR. Treat this as historical evidence from a separate project, not proof of Npay's current account entitlement.

Do not silently replace an unsupported AED currency pair with USD or perform undocumented currency conversion.

## Publishing indicative prices to agents

In the master dashboard, open **Pricing & routes → Agent exchange rates → Manage rate**. Select a manual price or a current Finxplor observation, choose its lifetime, and select **Publish to agents**. One publication applies to all Npay sandbox agents for the selected USD/BDT, USD/INR or USD/PKR pair. Withdrawal and expiry end the publication for new estimates. Earlier revisions stay in the audit history and saved drafts retain their original price.

| API | Contract |
| --- | --- |
| GET `/v1/admin/finxplor/pricing` | Admin session. Returns the latest revision, source, expiry and provider observation eligibility for each pair. |
| POST `/v1/admin/finxplor/pricing` | Same-origin admin session. Supply `requestId` (UUID), `currency`, `expectedRevision` (initially zero) and `source`. MANUAL takes a decimal string `rate` and integer `minutes` (1–1440). PROVIDER takes an `observationId` and `minutes`. WITHDRAWN takes neither. |
| GET `/v1/mobile/finxplor/pricing` | Agent session. Optional `baseCurrency=USD` (default) or `baseCurrency=AED`. Returns active publications for that base. The agent app checks current rates on entry and polls while displayed. |

Publication requests accept `baseCurrency`, defaulting to USD for existing callers. AED/BDT, AED/INR, AED/PKR and AED/PHP support MANUAL and WITHDRAWN. Each base/destination pair has independent revisions. A rate is destination units per one base unit. The agent sees AED indications on the destination screen and an indicative receiving amount when entering AED on wallet routes. Executable quote terms and USD-funded Finxplor drafts continue to use their own pricing.

The database serializes publication per pair. Exact retries return the original revision. A stale revision, changed retry payload or ineligible provider observation returns HTTP 409. Provider prices come from the latest successful, currently valid observation only if the most recent inquiry itself succeeded. Their lifetime ends at the earliest of the requested expiry, the documented provider expiry and Npay's observation freshness deadline.

Estimates and drafts accept `agentRateId` (UUID or explicit null) to bind what the agent saw. A changed selection returns HTTP 409. The optional `agentPrice` response includes the publication ID, rate source, revision, expiry and estimated receiving amount. For these two-decimal currencies, Npay multiplies USD minor units by the exact decimal rate and rounds half up to the nearest destination minor unit. Provider estimates remain recorded independently. Transfer submission requires independently qualified terms matching the bound rate, including the existing fee, debit, recipient and approval checks. Publishing a price creates no financial posting.

---

