# Environment assessment — 5 December 2026

Sandbox is the achievable development path. Production remains blocked by the recorded provider permission denials, disabled corridor profiles, absent commercial terms, and deployment controls described in `photonpay-production-verification.md`. An RSA key pair or successful token login does not establish payout permission.

## Review findings

- Current account API provides admin/agent sign-in, encrypted onboarding, pending top-ups and read-only production verification. It starts through `api/src/account-main.ts`.
- The older domain engine contains transfer, KYC, allocation, accounting and mock worker flows. It is not the transfer service behind the current account/mobile app. Previous delivery reports describe different application stages and cannot establish current end-to-end readiness.
- The current offline provider check recognizes sandbox credentials and keys, but reports no approved bKash or GCash profile. Production credentials remain separately namespaced. No credential or production approval was copied into a sandbox profile.
- Saved provider evidence records successful sandbox reads and an approved GCash recipient, but no completed sandbox payout. The missing account-specific approval reference, network, fee bearer, payer-name policy and purpose cannot be inferred from a recipient or an indicative FX rate.
- The workspace has no root Git checkout, so review used source, scripts, tests and saved reports rather than commit history.

## Implemented path

`npm.cmd run sandbox` serves a separate loopback browser demo on port 4200 using the existing domain engine. It creates only synthetic in-memory state and makes no provider calls. The demo supports both corridors, quote acceptance, stable submission references, completed synthetic receipts and reconciliation. Generated encryption keys are fresh per session. Its fixture clock is 30 November 2026. It does not modify the retained database, existing onboarding key, operator passwords, production configuration or account app.

`npm.cmd run sandbox:rehearse` exercises both corridors from the terminal. `npm.cmd run sandbox:check` reports offline provider readiness, with no credentials in its output. A successful local rehearsal does not mean PhotonPay settled a transfer.

## Next provider step

The read-only discovery rerun on 5 December succeeded: merchant verified, two approved GCash recipients, zero matching bKash recipients, zero payout orders, and a USD/PHP indicative rate of `62.95362825`. This strengthens the choice of GCash as the first external sandbox corridor. GCash still lacks `approvalRef`, `clearingNetworkName`, `feeBorneType`, `usePobo` and `paymentPurpose`; no payout was submitted.

Use the existing read-only `npm.cmd run photonpay -- sandbox-discovery --gcash` command to inspect the actual sandbox. To enable provider submission, obtain account-specific sandbox route terms and populate the documented `PHOTONPAY_ROUTES_JSON` fields. The existing connector rejects unapproved routes. Keep production profiles disabled until the separate production gates are satisfied. The local demo remains usable while those external requirements are pending.

### GCash candidate reviewed at 14:03 UTC

The sandbox again returned two approved Philippine GCash recipients in PHP and zero payout orders. Both USD and PHP were present in the member wallet inventory. The live route check returned `ROUTE_APPROVAL_REQUIRED` without an outbound request. No provider order was submitted. The two contacts' approval statuses alone cannot identify the intended synthetic fixture.

The public v4 payout description instructs merchants to use the e-wallet operator for `tradeInfo.clearingNetworkName`. This makes the observed operator `GCash` the candidate for testing. The published network enum omits both `GCash` and `GLOBAL_GCash`. The latter spelling was absent throughout the public specification. The proposed `OUR`, `N` and `other_payout` are listed values for the fee bearer, POBO flag and payment purpose. The proposed currencies map to `tradeInfo.payoutCurrency=USD` and `tradeInfo.receivedCurrency=PHP`. The sandbox tests cover the exact signed request using an in-memory transport and the existing offline fixture. These checks do not establish member-specific acceptance or pricing. [PhotonPay payout schema](https://api-doc.photonpay.com/data/2026-10-29_en.json)

Npay records its own `approvalRef` against the member's sandbox route approval document. This field stays out of the provider request. The saved profile is explicitly disabled and has no approval reference. After the account-specific route and policies are evidenced, an operator can bind that record to the sandbox profile. For the individual test, use an existing instruction or identify the synthetic contact by its fixture/registration reference, specify the PHP target and maximum total USD debit, and follow the maker, independent checker and agent reservation workflow. The worker submits the reserved instruction once and uses its stable reference for status lookup. [Npay sandbox command workflow](../packages/provider-photonpay/README.md#sandbox-transfer-api)

### Owner authorization for one GCash sandbox instruction

On 5 December 2026 the project owner authorized one test with a synthetic GCash beneficiary, exactly PHP 100.00 to the recipient (`10000` minor units), and a maximum **total** debit of USD 10.00 (`1000` minor units), including fees. This records the test scope only. The maker and an independent checker must use the existing instruction workflow after route and pricing verification.

| Evidence needed | Result of the project search |
|---|---|
| Account-specific sandbox route activation | The saved `PHP_GCASH` profile is disabled. The project search found no merchant-specific record confirming the USD-funded PHP GCash clearing network, fee bearer, POBO setting and permitted purpose together. Npay's `approvalRef` must identify that record. The offline rehearsal uses fixture values and rolls back. |
| Internal beneficiary registration | An authenticated, member-scoped sandbox list returned two approved Philippine GCash contacts in PHP. Neither row supplied its original merchant `requestNo`, a `registrationNo`, or a synthetic-fixture marker. No matching sandbox registration receipt was found in the accessible project records. The configured application role cannot enumerate private instruction rows. Correlation requires the original Npay registration receipt or an existing instruction readable by an authorized operator and evidence of the synthetic beneficiary binding. |
| Maximum debit before submission | The connector sends a fixed PHP receiving amount and checks the actual USD principal plus fees against the limit after the payout response. Before dispatch, the workflow needs an applicable binding price or a provider-enforced upper bound covering the entire debit. The existing evidence supplies neither. [Connector dispatch](../packages/provider-photonpay/client.mjs) |

No instruction was prepared, approved, reserved or submitted for this authorization. No payout reference exists for this attempt.

### PHP 100 sandbox check on 5 December 2026

The member-scoped signed USD/PHP FX inquiry for exactly PHP 100.00 returned USD 1.59 at `62.95362825` with an 11-second lifetime (provider timestamp `2026-12-05T14:57:13`). This is an expired FX-only observation. It supplied no GCash payout fee. The v4 payout request accepts a sending or receiving amount and exposes neither an FX inquiry ID nor a maximum total debit field. The wallet API specification reviewed contains an FX quote endpoint and no payout fee preview. [PhotonPay API specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

Sandbox discovery returned three approved Philippine PHP GCash contacts and zero payout orders. None of the three list rows supplied a merchant registration reference, a synthetic-fixture marker, or values for `clearingNetworkName`, `feeBorneType`, `usePobo` or `paymentPurpose`. Both network spellings (`GCash` and `GLOBAL_GCash`) were tried against a disabled offline draft. Both returned `ROUTE_APPROVAL_REQUIRED`. No live payout request was used to test either spelling. All 29 connector unit tests passed.

To repeat the standalone FX inquiry from PowerShell with the existing sandbox configuration, use `npm.cmd run photonpay -- quote USD PHP 10000 (Get-Date -Format yyyy-MM-dd)`. The sandbox instruction still needs a verified route record, a synthetic beneficiary binding and a pre-submission commitment covering fees and FX within the USD 10.00 ceiling before independent checker approval.

### Sandbox Master Service Agreement v6.0

Schedule 4 §§1–2 and 5 describes payout instructions through the dashboard or API in supported currencies and requires sufficient funding for the applicable fees. Section 7.1 of the master terms provides for service-specific fee acceptance. The linked agreement does not name GCash or the Philippines, specify this member’s USD-to-PHP wallet route or state its fee. It supplies general payout terms. The route approval reference and the USD 10.00 pre-submission debit limit still require account-specific evidence. [PhotonPay sandbox Master Service Agreement v6.0](https://portal.sandbox.photontech.cc/services/agreement_master_terms_20250726174249204?version=6.0&uk=y)

## Verification

All 108 unit tests passed, including the new tests for both corridors, exact balances, duplicate submission, quote tampering, unsupported routes, overspending and independent session reset. Backend and dashboard type checking passed. The terminal rehearsal produced two completed synthetic receipts, AED 790 available, zero reserved and MATCHED reconciliation. `backend/tests/e2e/sandbox-demo.mjs` passed through Chromium for both corridors, consent, receipts, an exact AED 210 combined debit and matched reconciliation. These checks do not certify a production deployment or current account/mobile integration.
