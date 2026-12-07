# Production route candidates — 2026-12-04

Production status: **NO-GO**. Both routes are disabled. No payouts, recipient registrations, FX trades or ledger changes were performed.

## DONE

Inspected `packages/provider-photonpay/settings.mjs`, `production.mjs`, `client.mjs`, sandbox dispatch and the production verification migrations. Generated `packages/provider-photonpay/production-routes.json`, keyed by the existing `BDT_BKASH` and `PHP_GCASH` names. Exact operator/network capitalization is preserved. Preview-only fields remain under `preview`; amounts and provider codes are strings. Observed prices, fees, exchange rates and transient identifiers are absent. Member binding and approval fields are null because this artifact is an unapproved candidate, not an account entitlement.

Added explicit rejection of `enabled:false` to the existing approval validator, including when all other approval fields are present. Existing profiles without an enabled flag retain their existing behavior. The production payout endpoint remains blocked by the unchanged transport allowlist.

Added `node backend/scripts/local/photonpay.mjs production-route-candidates`. It authenticates at the official production host, checks the USD account's merchant binding, then signs documented `recipient/front/end` inquiries for both individual-wallet candidates. It never promotes candidates to approved profiles. Successful field discovery would still leave network compatibility, pricing and remittance authorization unverified. No portal endpoint is used. Run from the repository root.

The live network-enabled run reached the token endpoint: HTTP 200, application error `union-oauth2-local:00289`. No token was issued; neither route's field inquiry could run. This repeats the earlier connectivity blocker; it does not contradict the operator's separate portal preview observations. Do not infer the cause from this code alone.

Merchant key files, environment credentials, platform pin, signature policy, exception approvals, webhook policy and dispatch allowlist were preserved.

## PENDING

| Requirement | Evidence and blocker |
| --- | --- |
| Public API compatibility | The existing v4 integration uses `digitalWalletOperator` and `clearingNetworkName`. Preview strategy 20, payout code 25 and route version 1 have no verified mapping in this integration. The preview's `payer` is not automatically mapped to API `OUR`. PhotonPay must confirm both exact networks for Npay's merchant under the public API. |
| Dynamic fee and FX | Existing `indicativeRate` and `exchangeQuote` retrieve provider data dynamically using exact decimal strings; production transport deliberately blocks those endpoints under current policy. No verified public payout fee-quote endpoint is available to this work. No new production pricing implementation or static fallback was added. The candidate inquiry reports pricing blocked. An FX-only quote cannot establish a wallet payout fee or guaranteed recipient amount. |
| AED to USD | Npay collects AED while both candidates debit USD. Account currency presence and indicative AED/USD rates do not approve funding. Obtain written approval for collection ownership, prefunding versus just-in-time conversion, eligible AED/USD pair, settlement accounts, cutoffs, value dates, liquidity buffers, fees, refunds and treasury reconciliation. No funding model is approved here. |
| Expiration | Preview `rateTtl=50` is retained as an observation, not a usable quote deadline or verified unit. Confirm public API TTL units, timestamp timezone, lock semantics and when the provider considers a quote consumed. A future quote implementation must persist the provider quote binding and conservative absolute expiry, reject expired quotes before reserve/submission and require renewed customer consent on repricing. |
| Limits | 121875.00 BDT and 500000.00 PHP are observed maxima, not approved enduring limits. Confirm min/max, per-wallet and cumulative limits, funding/debit limits, fees, KYC tiers and whether limits apply before or after fees. Exact minor units are 12187500 BDT and 50000000 PHP. No observed limit authorizes dispatch. |
| Recipients | Individual account type and postal-code observation are retained. Live beneficiary requirements are unverified after authentication failure. Confirm wallet format, names, phone, country, address, identification, sender data and supplementary documents through the documented inquiry and merchant agreement. Do not suppress a public API required field based on the preview's postal-code flag. |
| POBO and use | `onlyPobo=1`, `customer_only`, `isPobo=N` and `supplier` are unresolved. No automatic `isPobo` to `usePobo` mapping or change to `other_payout` was made. Obtain explicit consumer-remittance authorization, definition of customer/sender, sender onboarding and KYC/AML duties, required POBO payloads and purpose mapping for both corridors. A supplier preview is not remittance authorization. |
| Durable dispatch | Existing sandbox database claims, stable request references, reserves and unknown-outcome lookup remain in place. Production observation has unique merchant/request and merchant/order constraints, immutable expectations/events, expiring leases and deduplicated notification hints. These do not constitute a production financial dispatch implementation. Production submission remains unavailable. Before release, implement and rehearse the approved production state machine with committed intent before network I/O, immutable payload binding, merchant-scoped unique business/idempotency keys, unknown-outcome recovery by the original reference without blind retry, independent ledger evidence and settlement reconciliation. |

## NEXT

1. Resolve the production OpenAPI authentication failure with PhotonPay using redacted error evidence and actual egress allowlisting; do not rotate the registered merchant key speculatively.
2. Obtain the merchant-specific public API contract, fee-quote mechanism, binding FX/debit ceiling terms, POBO sender schema, consumer-remittance entitlement and AED/USD settlement agreement. Confirm portal/public API differences explicitly.
3. Repeat the read-only candidate inquiry; review actual recipient requirements and commercial/security evidence. Keep routes disabled while any gate is unresolved.
4. Implement dynamic payout pricing and durable production dispatch only against those verified contracts, then rehearse expiration, concurrent duplicate requests, timeouts, crash recovery, replay, refunds and settlement mismatches without sending production funds. Obtain explicit release authorization.

## Validation

89 unit tests passed, including three new candidate tests: disabled-profile rejection and exact limits; signed inquiries with exact operators, official paths and no approval promotion; merchant mismatch stopping before inquiry. The three candidate tests passed again after the artifact-path adjustment. Backend TypeScript checking passed. The generated-secret scan passed across 305 project text files and available dashboard static assets. Existing tests cover dynamic rates, sandbox quote expiry, ambiguous submission recovery, duplicate prevention and production security policy. Live candidate validation failed at authentication as described above. Database migrations and retained-data tests were not run or changed for this patch.

## Sources and scope

- [PhotonPay OpenAPI reference](https://api-doc.photonpay.com/?lang=en) and the existing connector's [versioned reference](https://api-doc.photonpay.com/data/2026-10-29_en.json). The versioned document could not be fetched during this session; no claim of a fresh full specification audit is made.
- [PhotonPay pricing](https://www.photonpay.com/pricing) identifies wallet payouts but says availability and terms depend on eligibility and pricing can change. It cannot establish Npay's fee schedule.
- [PhotonPay fee FAQ](https://www.photonpay.com/us/helps/faq/WEBHPQ2087004084820246528) directs merchants to actual payout pricing; it supplies no authorized fee-quote API contract.

Files changed: `packages/provider-photonpay/production-routes.json`, `route-candidates.mjs`, `settings.mjs`, `client.mjs`; `scripts/local/photonpay.mjs`; `tests/unit/production-route-candidates.test.mjs`; this report. No private key or `.env` changes.
