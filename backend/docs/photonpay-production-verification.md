# PhotonPay production verification

Production dispatch is disabled. Npay can authenticate, query account data and observe existing payout orders. Production webhook ingress is disabled by default. The active API exposes no payout submission or production ledger posting endpoint. Repeated or delayed notifications cannot change financial state. The polling process requires neither the merchant signing key nor the platform verification exception.

## Keys and approval

Npay signs outgoing requests with its registered PKCS#8 RSA private key. All Npay merchant keys require at least 2048 bits. The company public PEM remains the counterpart of that private key. PhotonPay's separate platform key belongs in `PHOTONPAY_PRODUCTION_PUBLIC_KEY` as SPKI PEM or Base64 SPKI DER. The loader canonicalizes DER, rejects malformed encodings and compares SHA-256 to `0f464c01f0397f0c8d77c8038dae238d8e7570df103ea9cfba748e3093900e49`. It rejects every other production platform key, including an unregistered stronger key. Rotation requires a reviewed pin change.

The default status for this key is `PIN_MATCHED_EXCEPTION_DISABLED`. Separate security approval must identify the production member, pin, decision reference and expiry. A reviewed release can add those four fields (`memberId`, `fingerprint`, `reference`, `expiresAt`) to `approvedExceptions` in `platform-key.mjs`. The deployment operator must also opt in with `PHOTONPAY_PRODUCTION_PLATFORM_RSA1024_ENABLED=true`. No approval ships with this implementation. Approval makes the public key available for verifying a signature. It cannot enable webhooks, submissions or ledger posting. The worker uses authenticated HTTPS reads under either setting.

PhotonPay documents MD5withRSA for signed API bodies. RSA-1024 has a lower security margin than Npay's signing standard. MD5 lacks the collision resistance required for reliable digital signatures, including when used with a longer RSA modulus. Pinning establishes key identity. It does not strengthen the signature algorithm. Authenticated polling reduces exposure to forged webhook content. It still trusts the provider's records, Npay's stored expectations, TLS trust store, application credentials, operator identity and host. [PhotonPay OpenAPI](https://api-doc.photonpay.com/?lang=en) · [RFC 6151](https://www.rfc-editor.org/rfc/rfc6151) · [NIST SP 800-131A](https://csrc.nist.gov/pubs/sp/800/131/a/r2/final)

An optional signed notification can wake a poll for an existing order. It requires security approval for the exact platform key and a separate `PHOTONPAY_PRODUCTION_WEBHOOK_HINTS_ENABLED=true` deployment setting. The handler verifies the signature against the bounded original body before looking up the merchant and both references. A unique immutable hint per order deduplicates concurrent deliveries, repeated bytes and later signed encodings. The signature does not establish freshness. Periodic polling picks up subsequent events. The current policy has no approval and the handler returns HTTP 404.

## Run from the Npay root

```powershell
npm.cmd run db:migrate
npm.cmd run db:verify
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File backend/scripts/local/payout-wallet-key.ps1
npm.cmd run build:backend
npm.cmd run photonpay -- production-check
npm.cmd run photonpay -- production-readiness
npm.cmd run photonpay -- production-readiness PHP_GCASH
npm.cmd run photonpay:reconcile -- --once
```

With a corridor argument (`PHP_GCASH` or `BDT_BKASH`), readiness first checks the configured production route, commercial terms file and signing key. Missing prerequisites produce a failure before authentication or disclosure of recipient data. A refused wallet-status signature or any product status other than `ENABLED` stops the check. Once the wallet check succeeds, the command checks the corridor's funding currency and requests its beneficiary field requirements. It produces no quote, reservation or payout.

Run `npm.cmd run photonpay:reconcile` for continuous polling. The standard `npm.cmd run dev:worker` entry point also selects this worker when using the account database without legacy dedicated-worker settings. Supervise this process and the local API in any operational installation. Restart after configuration changes. The readiness command uses the official fixed HTTPS host, validates certificates, refuses redirects and permits only specific read endpoints plus authentication. It checks the default merchant's USD balance before querying signed PhotonWallet status or listing account currencies. Beneficiary field inquiries require a configured account-specific profile. Account currencies and recipient requirements do not establish corridor entitlement. The published wallet API does not list a merchant-approved route catalogue. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

## Track an existing order

An authenticated master-admin web session can POST to `/v1/admin/payout-verification`. Start from previously approved local terms and the existing PhotonPay order reference. Supply `route`, `requestNo`, `payoutOrderNo`, `contactId`, `walletAccountId`, and three money objects named `funding`, `received` and `fee`. For example, the shape of a fee is `{"currency":"USD","amountMinor":"1"}`. The current route policy requires the fee in the funding currency. Enrollment only creates a watch record. The server derives the merchant, funding and receive currencies, policy digest and administrator identity. An existing terms file and local route profile are prerequisites. Their presence alone cannot prove commercial approval.

A per-order keyed wallet digest binds recipient identity without storing the raw wallet ID. Duplicate enrollment with identical terms returns the same internal ID. Changed terms or conflicting order references are rejected. The administrator endpoint `GET /v1/admin/payout-verification/alerts` and the dashboard show unresolved failures or overdue checks. IDs and reason codes may be logged. Wallets, provider bodies, tokens and key material are excluded.

The worker leases one due record and queries the authenticated default merchant balance and `GET /wallet/openApi/v4/payout/order/list` using both the original Npay request number and the provider order number. The provider may omit the original request number from its response. Npay requires exactly one result under both filters and validates any echoed reference. It compares merchant, recipient contact and wallet, country, network, fee bearer, purpose, POBO policy, both currencies, exact funding and received amounts, exact fee and final status. Missing evidence, changed terms, adjustment flags, ambiguous orders and failed reads stay pending. The published order schema spells the wallet field `digtalWalletAccountId`. Conflicting spellings trigger review. [Order-list schema](https://api-doc.photonpay.com/data/2026-10-29_en.json)

The database commits each result and its next check time together. A stale or duplicate lease cannot insert another result. Pending checks retry after five minutes. Verified orders are rechecked daily for subsequent changes. A process crash releases the claim through a two-minute lease expiry. Each successful comparison is evidence only. No wallet or ledger writes follow. The expectation, schedule, observation and replay-hint tables are scoped to the dedicated `npay_local` account database. Append-only triggers protect expectations and evidence from ordinary updates, deletes and truncation. Database owners and host administrators remain privileged trust boundaries.

## Release gates

### 4 December 2026 blocker investigation

The account API reads `backend/private/agent-onboarding-v1.key` as 32 raw bytes. Its SHA-256 must match every stored `npay_app.agent_onboarding.key_id`. This path is fixed in the loader. Changing an environment variable cannot recover the original key. A read-only transaction against `npay_local` found one profile and four documents. The stored fingerprint was `b20cdb9433eaec804ab27b201f512bd6d9e03807fe3ded2f0f60e2aefd6a2aa5`. The actual loader rejected the 47-byte file. An authorized in-memory examination found a Unicode replacement character and no matching key in the tested reversible representations. The investigation did not establish how the file changed.

The operator will stage a protected, separate copy of the original key from backup or version history. The current file's last write was 14:11:02 UTC on 4 December. Check the candidate's length and fingerprint before restoring it. Preserve the current file in a protected backup, restrict access to the restored file and re-run the normal loader and full startup. A database dump contains the fingerprint and ciphertext. Recovery requires the corresponding key.

The production CLI and backend environment-file loader resolved the same production credentials. The local check found no duplicate entries, whitespace, encoding issue or inherited override for the authentication fields. The previous token request returned HTTP 200 with application error `union-oauth2-local:00289`. At 16:43 UTC on 4 December, one direct-authenticated USD account inquiry using the documented `X-PD-AUTHORIZATION` header returned HTTP 401 and code `1002`. It returned no verified balance. The public API reference lists `1002` as “invalid token”. The specific cause of the token-service code and this merchant's production access remain unconfirmed. Confirm the active production application and its server-IP entry in the production portal before retrying authentication. [PhotonPay Open API](https://api-doc.photonpay.com/?lang=en) · [PhotonPay integration guide](https://www.photonpay.com/helps/article/ano1683424004985204736)

The offline production check reported dispatch disabled and the pinned platform-key exception disabled. Merchant data, beneficiary requirements and payout routes remain unverified in production. The full regression run awaits successful key recovery and production authentication.

### 5 December 2026 production authentication

The operator confirmed saving the Npay server IP in the production allowlist and matching the App ID to the production dashboard. At 10:54 Dubai time (06:54 UTC), one production token request completed over TLS 1.3 with HTTP 200 and provider code `0000`. The client accepted the returned token and expiry. Seven seconds after the start of the token request, the same client used that token in `X-PD-TOKEN` for `GET /wallet/openApi/v4/account/single?currency=USD&accountType=FT10001`. PhotonPay returned HTTP 401. The response yielded no verified merchant, balance or more specific error code. This check followed the documented main-member lookup. The reason for the denial remains open. [PhotonPay account API](https://api-doc.photonpay.com/?lang=en)

Confirm the production application's permission to query this wallet and the provider-side reason for the 401 before repeating the balance inquiry. Signed wallet status and beneficiary and route inquiries await merchant verification. Production dispatch remains disabled. Onboarding recovery is a separate outstanding requirement for the full backend regression.

### 5 December 2026 wallet authorization comparison

At 11:09 Dubai time (07:09 UTC), a single login to `https://x-api.photonpay.com` returned HTTP 200 and code `0000`. Npay extracted `data.token` without trimming or rewriting it and checked its expiry against local and provider time. The token expired at 13:09 Dubai time. The diagnostic checked the exact outgoing header and value on each request, used a direct IPv4 TLS 1.3 connection, disabled proxy handling and followed no redirects. A synthetic loopback test independently observed the regular application client's header at a receiving HTTP server. Provider-internal header handling is not observable from Npay.

| Production inquiry | Token HTTP / application code | Direct authentication HTTP / application code | Verified result |
|---|---|---|---|
| `GET /wallet/openApi/v4/account/single`, USD available balance | 401 / `union-oauth2-self:29509` | 401 / `union-oauth2-self:29509` | No balance or default-member binding returned |
| Same GET with the configured Member ID and JSON content type | Not repeated | 401 / `union-oauth2-self:29509` | Provider message referred to API permission |
| `GET /wallet/openApi/v4/account/list`, member-owned accounts | 401 / `union-oauth2-self:29509` | 401 / `union-oauth2-self:29509` | No account list |
| `GET /wallet/openApi/v4/recipient/list`, digital wallets (PTW) | 401 / `union-oauth2-self:29509` | 401 / `union-oauth2-self:29509` | Recipient counts and approvals unknown |
| `GET /member/openApi/v4/photonPass/single`, default member | 401 / `union-oauth2-self:29509` | 401 / `union-oauth2-self:29509` | No PhotonPass record or main Member ID returned |
| `POST /member/openApi/v4/wallet/status/query`, signed PhotonWallet inquiry | 401 / `1001` | 401 / `1001` | Provider rejected the signature before returning a product status |

Direct authentication used the documented `X-PD-AUTHORIZATION` header. Token authentication used `X-PD-TOKEN`. The comparison made one token request and eleven read-only business requests including the explicit-member comparison. The wallet gateway denied access with either method. Npay cannot determine the precise missing permission from this response. The registered-key issue is a separate observation on the signed endpoint. A signature over the exact UTF-8 JSON body verified against Npay's saved 2048-bit merchant public key and the previously recorded public fingerprint. The algorithm matches PhotonPay's published Python example. The current key binding in the merchant portal and the wallet's product status remain unverified. [OpenAPI reference](https://api-doc.photonpay.com/?lang=en) · [Signature guide](https://www.photonpay.com/helps/article/ano2003400014134521856)

Both the disabled candidate file and the production environment loader contain `BDT_BKASH` and `PHP_GCASH` with matching environments, operators and network names. Discovery reads the candidate file. Runtime approval reads `PHOTONPAY_PRODUCTION_ROUTES_JSON` independently and accepted zero routes. Neither `GLOBAL_bKash` nor `GLOBAL_GCash` appears in the 2026-10-29 public specification. The published recipient-field request enumerates PayPal for the operator. These results leave both Npay corridors unverified. The specification documents an indicative FX rate GET and an FX-only quotation POST. The payout settlement-amount GET takes an existing request reference. No standalone pre-payout wallet fee quote or merchant-approved network catalogue was found. No live pricing request was made after the merchant checks failed. [Versioned public specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

From the Npay root, run the first command for offline unit tests. The second command repeats the live comparison and is appropriate after a change in app permissions or key-binding evidence. An unsuccessful balance check produces a nonzero exit status. The ordinary API and worker do not invoke the diagnostic.

```powershell
node --test backend/tests/unit/*.test.mjs
node backend/scripts/local/production-wallet-audit.mjs
```

The backend unit suite passed all 96 tests. This included header transmission, token expiry, redaction, member mismatch, refusal handling and default versus explicit member scope. The application now preserves the `union-oauth2-self` code and distinguishes explicit API permission and signature refusals from a rejected token. No database, credential, key or dispatch configuration changed.

### Signature rejection and App Secret rotation

The offline check exercised the production client's signed wallet-status path with an in-memory transport. The production loader resolved `PHOTONPAY_PRODUCTION_RSA_PRIVATE_KEY_PATH` to `backend/private/photonpay-production-private.pem`. The public key derived from that private key, the saved merchant public PEM and the historical registration fingerprint all matched at 2048 bits. Their SHA-256 fingerprint over DER-encoded SPKI was `6b578b61414ad6c67440366c66035e6d14ce47322b18f99ae87bdc8e1e2d81b7`. Comparing the **current** production portal registration requires an independent merchant public-key export or SPKI fingerprint for the same App ID.

The separate `PHOTONPAY_PRODUCTION_PUBLIC_KEY` matched both the platform key previously supplied from the dashboard and Npay's production pin. Its 1024-bit SPKI fingerprint was `0f464c01f0397f0c8d77c8038dae238d8e7570df103ea9cfba748e3093900e49`. The platform verification exception remains disabled. Only the merchant private key signed the outgoing payload.

The serialized UTF-8 body supplied to the HTTP Request contained the member ID and the PhotonWallet product code. Recovering the PKCS#1 v1.5 DigestInfo with the merchant public key confirmed a single MD5 digest over those exact body bytes. The client supplied a canonical Base64-encoded, 256-byte signature in `X-PD-SIGN`, the access token in `X-PD-TOKEN`, and JSON content type. Changing one body byte failed signature verification. All six focused wallet diagnostic regression tests passed. The local results do not establish why the live service previously returned `1001`. [PhotonPay signature guide](https://www.photonpay.com/helps/article/ano2003400014134521856) · [PhotonPay Open API](https://api-doc.photonpay.com/?lang=en)

The production App Secret was reported exposed. Further live verification awaits provider-side rotation of that secret for the existing App ID, revocation of the old value and installation of the replacement as `PHOTONPAY_PRODUCTION_APP_SECRET`. At inspection, the local environment file inherited modify access for the workspace sandbox group. Limit access to the operator and required runtime identities when installing the replacement. Keep credential values and private key material out of the report. After verifying the portal public keys and the rotated configuration, perform one signed, read-only wallet-status inquiry and record only its HTTP status, provider code and validated outcome. Production payouts remain disabled.

The operator subsequently supplied both current production portal exports. After normalization to SPKI DER, `portal-merchant-public.pem` matched the public key derived from the configured production private key and the saved merchant public PEM (RSA-2048). Separately, `portal-platform-public.pem` matched `PHOTONPAY_PRODUCTION_PUBLIC_KEY` and the production pin (RSA-1024). The fingerprints are recorded above. Both comparisons were offline. The earlier provider signature rejection remains unexplained. Confirmation of App Secret rotation, old-secret revocation and replacement configuration is pending before the single signed inquiry.

**Post-rotation verification, 5 December 2026 at 12:21 Dubai time (08:21 UTC).** The operator reported replacing the production App Secret. Npay loaded the saved value from `backend/.env`. Windows file permissions were restricted and verified for the file owner, SYSTEM and local administrators. Both portal fingerprints matched again, and the portal merchant public key verified the signature over the exact bytes prepared for transmission. One production login over TLS 1.3 returned HTTP 200 and provider code `0000` with a fresh token. The single signed `POST /member/openApi/v4/wallet/status/query` using that token returned HTTP 401 and provider code `1001` (signature rejected). The provider returned no verified wallet product status. Old-secret revocation was not independently tested. Production dispatch remains disabled.

**Controlled GCash test, 5 December 2026 at 08:42 UTC (12:42 Dubai).** The project owner confirmed GCash approval and authorized a single payout to the designated recipient with a maximum USD wallet debit of 1.00 including all fees. This records the owner's decision. The production configuration contained no loaded commercial terms document or enabled route.

| Production check | Evidence |
|---|---|
| Merchant and platform keys | Normalized SPKI fingerprints matched both portal exports. The 2048-bit merchant private key signed the inquiry. The separately pinned 1024-bit platform verification exception remained disabled. |
| Request signature | The merchant portal key verified the signature over the exact UTF-8 JSON buffer handed to HTTPS. The recovered PKCS#1 v1.5 DigestInfo contained the MD5 digest of that same buffer. |
| Fresh token | One production login over TLS 1.3 returned HTTP 200 and application code `0000`. The signed inquiry carried the returned token. |
| Signed production wallet status | One read-only `POST /member/openApi/v4/wallet/status/query` returned HTTP 401 and application code `1001`, classified as an invalid signature. The reason for the difference between local verification and provider acceptance remains unresolved. |
| Stop condition | No balance, recipient, fee, FX or payout inquiry followed. No payment was queued or submitted. No transaction reference, ledger posting or wallet movement was created by this run. Both routes stayed disabled. |

The standalone read-only command is `npm.cmd run photonpay -- production-wallet-status`. It signs the same UTF-8 bytes it submits, obtains one token and makes one product inquiry. Further production attempts should follow new evidence about signature validation for this App ID. The previously observed wallet permission error (`union-oauth2-self:29509`) requires separate verification after signature acceptance.

**Offline follow-up to the 08:42 UTC rejection.** A regression test verifies PhotonPay's published request body, MD5 digest, public key and signature. Npay's 2048-bit test signer produced the same PKCS#1 v1.5 DigestInfo as the provider example. Removing a single space from the example invalidated the original signature. The backend build and all 101 unit tests passed. [PhotonPay signature example](https://www.photonpay.com/helps/article/ano2003400014134521856)

The saved merchant portal export includes PEM markers. The Base64 inside it decodes to the same RSA-2048 public key as Npay's local public PEM. The export does not establish the literal value stored by the production verifier. PhotonPay instructs operators to register only the Base64 content. Its integration guide describes a 1024-bit merchant key in a UAT context. Compatibility with Npay's 2048-bit key for this production App ID is still unconfirmed. [PhotonPay integration guide, section 5](https://www.photonpay.com/helps/article/ano1683424004985204736)

Inspect the saved **Merchant Public Key** field for this production App ID. If the portal masks or reformats the value, record that limitation. The 2026-10-29 public OpenAPI specification lists 162 paths and documents no inquiry for the signing fingerprint active at the gateway. If the field already contains only Base64, the outstanding evidence is the active fingerprint, support for RSA-2048 and wallet API permissions on the merchant account. The request to trace is the signed wallet-status inquiry at 08:42 UTC on 5 December 2026. This follow-up made zero authenticated production requests. Both routes remain disabled and the authorized USD 1.00 test remains unsubmitted. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

The operator subsequently confirmed that the saved production **Merchant Public Key** field displays the PEM markers. Npay prepared `backend/private/photonpay-production-public.base64.txt` from the existing merchant public key and verified that it decodes to the same registered SPKI fingerprint. The file contains 392 Base64 characters without a line break. The operator can paste its contents into that merchant field and save the correction. After the portal confirms the save, run one signed wallet-status inquiry. Provider acceptance of the corrected representation, support for this RSA-2048 key, and wallet API permissions remain unverified.

**After the Base64-only merchant key was saved, 5 December 2026.** The owner confirmed the portal save. Npay checked the clipboard-source file against the public key derived from the production signing key and the registered RSA-2048 fingerprint. At 09:09:40 UTC, a fresh production login returned HTTP 200 and `0000`. At 09:09:41 UTC (13:09:41 Dubai), one signed `POST /member/openApi/v4/wallet/status/query` over TLS 1.3 returned HTTP 401 and `union-oauth2-self:29509`. The provider message indicated denied API permission. The earlier signature error `1001` did not recur. The response supplied no product status, so signed access to this merchant's wallet remains unverified. The next check is whether the production App ID has access to wallet status, account balance, and recipient reads for this Member ID. The call stopped before any balance, recipient, pricing or payout request. Both routes were disabled, the terms document was unavailable, and no payout or ledger posting was created.

**Production member read permissions, 5 December 2026.** At 09:12:47 UTC (13:12:47 Dubai) one production login returned HTTP 200 and `0000`. The next two requests used that fresh token over TLS 1.3 and explicitly specified the configured Npay Member ID.

| UTC | Inquiry | HTTP | Provider code |
|---|---|---|---|
| 09:12:48 | `GET /wallet/openApi/v4/account/single` for the available USD balance (`FT10001`) | 401 | `union-oauth2-self:29509` |
| 09:12:48 | `GET /wallet/openApi/v4/recipient/list` for digital wallets (`PTW`, first page, one row requested) | 401 | `union-oauth2-self:29509` |

Both responses indicated denied API permission. Together with the signed wallet-status denial at 09:09:41 UTC, these demonstrate that all three reads were denied. The responses do not distinguish a missing product subscription, an application permission or a member-assignment issue. Balance and recipient status are unknown. No pricing or payout call followed. The published API documents a connected-member withdrawal permission inquiry. No operation was found to inspect or grant this production application's wallet read permissions. An account-specific record of PhotonWallet API activation and permitted endpoints for this App ID and Member ID is needed before retrying. The portal Permission Settings guide covers operator roles. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json) · [Portal Permission Settings](https://www.photonpay.com/uk/helps/article/ano2061791637582917632)

### Comparison with the working sandbox

The earlier Npay sandbox discovery reported one approved GCash recipient, an indicative USD/PHP rate of `63.03031405`, and no existing payout orders. Npay first obtained a token, read the default member's USD balance and checked the returned Member ID, then listed wallet recipients for the explicit member. The indicative FX inquiry used the same token. Merchant enrollment in Npay's local sandbox database serves the sandbox transfer workflow. Neither token generation nor those discovery reads consult that binding.

The production client uses the same login and balance code, with its own host and credentials. The production App ID, App Secret and Member ID each have one declaration and load without whitespace or mapping changes. Sandbox credentials were unavailable during that earlier comparison. The documented token response contains token and expiry fields. The balance and recipient endpoints specify a token header; neither lists an authorization-code parameter or requests an extra token scope. Production previously denied balance reads both with the token's default member and with the configured Member ID explicitly specified. [PhotonPay API reference](https://api-doc.photonpay.com/?lang=en)

Use `npm.cmd run photonpay -- production-gcash-discovery` after a production access change. This read-only command checks signed wallet status, verifies the USD balance belongs to the configured member, counts approved PH/PHP GCash recipients and reads the indicative USD/PHP rate. The production output omits recipient details. Each denial or scope mismatch stops subsequent requests. No merchant discovery request was repeated during the comparison. The rate and recipient count do not establish a payable quote, the designated recipient's approval or a guaranteed total debit.

### Production service access and GCash sandbox check on 5 December 2026

Npay tested the following documented production operations between 09:51 and 09:56 UTC. The two currency pairs were queried independently. Previously denied account, recipient and wallet-status reads were left alone.

| Production operation | HTTP | Provider code | Observation |
|---|---:|---|---|
| `POST /oauth2/token/accessToken` | 200 | `0000` | Production credentials obtained a current access token. |
| `GET /wallet/openApi/v4/exchange/rate` | 401 for each pair | `union-oauth2-self:29509` | Neither USD/PHP nor USD/BDT returned a production rate. |
| `GET /wallet/openApi/v4/payout/order/list` | 401 | `union-oauth2-self:29509` | Production order history is unknown. |
| `GET /collection/openApi/v4/ga/apply/available` | 401 | `union-oauth2-self:29509` | USD collection-account availability inquiry denied. |
| `GET /vcc/openApi/v4/getCardBin` | 401 | `union-oauth2-self:29509` | Issuing card BIN catalogue inquiry denied. |
| `GET /exchange-center/open/api/v1/report/availableSubscriptions` | 200 | `0000` | Two SFTP report catalogue entries returned. |
| `GET /exchange-center/open/api/v1/report/alreadySubscriptions` | 200 | `0000` | Zero existing report subscriptions returned. |

The API documents a distinct subscription state for the PhotonWallet product. The production app was previously denied permission to read that state. In sandbox, a signed wallet-status inquiry returned HTTP 200, `0000`, and **`NOT_SUBSCRIBED`** for the matching sandbox Member ID and product. In that same sandbox account, login, USD balance, account list, digital-wallet recipients, payout history and indicative FX all succeeded. Consequently the subscription state alone cannot diagnose Npay's production read permissions. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

The sandbox returned one approved PH/PHP GCash recipient, an indicative USD/PHP rate of `62.95362825`, and zero payout orders. Npay's GCash preflight returned `ROUTE_APPROVAL_REQUIRED` before any transport call. The sandbox profile lacked `approvalRef`, `clearingNetworkName`, `feeBorneType`, `usePobo` and `paymentPurpose`. No sandbox payout order or end-to-end settlement evidence was produced.

PhotonPay documents single e-wallet payouts in the merchant portal, lists GCash for the Philippines and bKash for Bangladesh, and specifies account-manager configuration for first-time e-wallet use. Existing account-specific evidence does not establish whether Npay has that configuration and the terms for agent-assisted customer remittances. [PhotonPay Global Payouts guide](https://www.photonpay.com/helps/article/ano1683385162555076608)

The separate FX quotation requires currencies opened on the member's wallet. The published settlement-amount response contains aggregate amounts. EcoSP payment links are for ecosystem service providers. None establishes a second automated route to Npay's wallet recipient. Both production routes remain disabled. This investigation submitted no payment or FX trade. [PhotonPay OpenAPI specification](https://api-doc.photonpay.com/data/2026-10-29_en.json)

### Production wallet access request for PhotonPay

The Npay project documents and production configuration yielded no merchant-specific API activation record. The production terms path was empty, both routes were explicitly disabled, and the production client supported read-only inquiries. The published specification dated 2026-10-29 includes a wallet status query and a connected-member withdrawal permission query. No documented operation was found to grant wallet API access to the calling production application. This review made no authenticated production request. The following message is ready for Npay's account manager or PhotonPay technical support. [PhotonPay API reference and support contact](https://api-doc.photonpay.com/?lang=en)

> **Npay production wallet API access — HTTP 401, `union-oauth2-self:29509`**
>
> Please trace the following requests for Npay's production merchant account on 5 December 2026. All times are UTC. Please confirm which Member ID is associated with our production App ID and whether PhotonWallet is active for that pairing. We can confirm the identifiers through our authenticated merchant channel.
>
> | Time | Operation | Result |
> |---|---|---|
> | 09:09:41 | `POST /member/openApi/v4/wallet/status/query` for PhotonWallet | HTTP 401, `union-oauth2-self:29509` |
> | 09:12:47 | `POST /oauth2/token/accessToken` | HTTP 200, `0000` |
> | 09:12:48 | `GET /wallet/openApi/v4/account/single` for USD, account type FT10001 | HTTP 401, `union-oauth2-self:29509` |
> | 09:12:48 | `GET /wallet/openApi/v4/recipient/list` for digital wallets (PTW) | HTTP 401, `union-oauth2-self:29509` |
>
> Both GET requests used the fresh token and our explicit Member ID. Please identify the missing permission or activation step for these reads. If our account is eligible, please enable the reads or give our account owner the exact self-service procedure. Please also confirm that the registered RSA-2048 merchant key is active for this App ID.
>
> For the planned USD-funded GCash payout in PHP, please confirm our account's permitted remittance purpose, approved network and fee bearer, minimum amount, and the documented method to obtain a binding pre-submission quote. We need the total USD debit including every fee, the final PHP amount, and the expiry time. Our first transfer has a USD 1.00 total-debit cap. Please advise if the minimum or fees make that amount ineligible. No payout has been submitted.

### Local verification commands

From the Npay root, run the offline security suite and the retained database rehearsal with these commands. The database rehearsal restricts claims to its own unique fixture and rolls back its rows. The account HTTP integration test also rolls back its sessions and fixtures.

```powershell
node --test backend/tests/unit/*.test.mjs
node --test backend/tests/integration/production-verification.mjs
npm.cmd run test:accounts
node backend/scripts/validation/scan-generated-secrets.mjs
```

### Implementation files

| Area | Files (relative to the Npay root) |
|---|---|
| Key policy and production client | `backend/packages/provider-photonpay/platform-key.mjs`, `settings.mjs`, `production.mjs`, `client.mjs`, `protocol.mjs`, `gcash-discovery.mjs` in the same package |
| Polling and notifications | `backend/packages/provider-photonpay/reconciliation.mjs`, `notification-handler.mjs` in the same package, `backend/scripts/local/production-reconcile.mjs`, `backend/worker/src/main.ts` |
| API and dashboard | `backend/api/src/account-main.ts`, `backend/api/src/modules/accounts.controller.ts`, `backend/packages/security/request-limit.mjs`, `master-admin/src/app/page.tsx`, `master-admin/src/features/reconciliation/verification-alerts.tsx` |
| Database | `backend/database/accounts.mjs`, `backend/database/payout-wallet-key.mjs`, `backend/database/accounts/003_payout_verification.sql`, `backend/database/accounts/004_payout_notification_hints.sql`, `backend/scripts/local/dedicated-container.mjs` |
| Operator tools and configuration | `package.json`, `backend/.env.example`, `backend/scripts/local/photonpay.mjs`, `backend/scripts/local/payout-wallet-key.ps1`, `backend/scripts/validation/scan-generated-secrets.mjs` |
| Tests and handoff | `backend/tests/unit/production-photonpay.test.mjs`, `backend/tests/unit/photonpay-security.test.mjs`, `backend/tests/integration/accounts.mjs`, `backend/tests/integration/production-verification.mjs`, `backend/packages/provider-photonpay/README.md`, this guide |

### Outstanding operational controls

The December 4, 2026 local verification found the following.

| Check | Result |
|---|---|
| Merchant key | The saved 2048-bit public and private keys verified an offline RSA signature. The public fingerprint matched the originally registered Npay key. The private file has an owner-only Windows ACL. |
| Platform key | SPKI fingerprint matched the pin. Exception disabled. No authentic provider-signed notification was available for a live positive test. |
| Production connectivity | TLS reached the production token service. HTTP 200 carried application error `union-oauth2-local:00289`. No token was issued. Merchant, balance, online signature acceptance and route or currency discovery remain unverified. |
| Database | PostgreSQL 17.12 on `npay_local`. Both forward migrations applied. Migration verification reported zero pending. No production order was enrolled by the checks. |
| Automated evidence | 86 unit tests passed. The retained-database rehearsal passed all six scenarios (seven Node test results including the parent). The compiled worker completed an empty cycle. Backend compilation and dashboard type checking passed. The text and dashboard asset scan found no configured secret values. |
| Full account API | The separate account integration suite failed startup at the existing agent-onboarding encryption-key integrity check. The verification controller passed HTTP tests with real database session checks in an isolated loopback application. The onboarding key and encrypted records were preserved. |

Migration SHA-256 for 003 is `e8d0b55add3b565d53feeee33498a3a8ed14c1880a7cc1162da8fbf5b67200e9`. Migration SHA-256 for 004 is `2b98bb0846528597fcde6414f3ca1bb2fb57fcb4cea99ba5763097d662f1c082`.

Preserve the dedicated owner-only `backend/private/payout-wallet-hmac-v1.key` with encrypted backups. It belongs exclusively to recipient verification. Provisioning refuses to create a fresh key over existing enrolled orders. Enrollment and polling bind the route and the SHA-256 digest of the local commercial terms document (PDF, TXT, Markdown or Word, up to 8 MiB). An amendment requires review. The merchant RSA private key and the agent onboarding encryption key have separate uses.

The runnable local API binds to loopback. Its development cookie, process-local rate limits and owner-backed database connection require a separate production deployment review, service-role separation, protected backups, TLS for operator access and durable operations monitoring. Dashboard alerts require a signed-in administrator. Off-host alert delivery and a supervised production scheduler require deployment configuration. Payout authorization, accounting and settlement are outside this observation path. Production stays NO-GO pending successful merchant authentication, an end-to-end signed inquiry, commercial approval, independent security review and explicit release authorization.
