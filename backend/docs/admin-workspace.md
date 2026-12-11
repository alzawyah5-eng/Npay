# Connected master-admin operations

Sign in at http://127.0.0.1:3000. All four registers use the assigned Npay ledger organization. Under **Agents → Agent access & support**, select the agent and **Activation**. For a new wallet, select the authorized branch and enter the AED transaction limit. Enter your administrator password and check the identity confirmation to issue the private reference and activate the wallet together. A new wallet starts at AED 0.00. Subsequent activation references reuse the same wallet. The agent redeems the reference under **Activate account** in the mobile app and signs in to view the wallet. A mobile top-up remains attached to its original account and reference.

## Operator sign-in

On **Agent wallets**, choose **Top up** on the intended agent's row. Enter the AED amount and use a maker session to request the allocation. A different checker opens **Manage wallet** and chooses **Approve allocation**. An authorized operator then chooses **Post allocation** to move funded treasury capacity into the wallet. **Manage wallet** also shows reservations and journals and lets a maker request recovery of unused capacity. Open **Top-up requests** in the sidebar to review requests submitted by agents.

The local web administrator can read the registers, open an empty wallet and reject an untracked mobile request with a reason. Funding requires a maker and a different checker. KYC decisions require an independent compliance reviewer. Each verifies their own passkey. Fresh sessions last five minutes.

## Managing top-up requests

Open **Top-up requests** in the sidebar. Each row shows its available actions. Selecting an action opens a confirmation for that request, agent and AED amount. Select the reference to view details.

| Request state | Admin dashboard action | What is recorded |
| --- | --- | --- |
| Requested | **Prepare allocation** or **Reject request** | A maker links one allocation to the request. Rejection requires a reason. For a mobile agent without a wallet, open the wallet first or reject the request. |
| In review | **Approve allocation** or **Reject request** | A different checker approves the prepared intent. Rejection closes the request and the unposted intent together. |
| Approved | **Post allocation** | A maker or checker posts the approved intent against current backing and funded treasury capacity. Only a successful posting credits the wallet. |
| Post failed | **Retry posting** when the original allocation is still approved and has no recorded posting | The database rechecks funding and uses the same intent and posting key. |
| Posted, rejected or cancelled | **View details** | Posted requests show the journal reference. Dashboard rejections show the saved reason and decision time. |

If the request and its linked allocation disagree, review them in reconciliation. The queue never creates a replacement allocation for an approved request. A stale version requires reloading the queue.

In a prepared request, **Funding evidence** shows the provider balance observation, when it was recorded, its reference and SHA-256 fingerprint. Expand **Recent treasury funding records** to compare the five latest verified credit records with their treasury issuance journals. These records belong to the pooled treasury. A posted allocation displays the exact snapshot referenced by its journal.

Treasury obtains cleared credit evidence from the company's bank or provider statement and a timestamped available balance from the configured AED provider account. Finance reconciles the credit and a checker issues capacity against verified funding. The local seed contains synthetic records. An automatic bank/provider import for this AED ledger is not configured. **Refresh evidence** rereads the ledger. When the backing checks pass and the treasury covers the request, the operator reviews the evidence, checks the confirmation and posts using their maker or checker session.

On the Npay Windows workstation, from the repository root, use the following to list memberships and issue a single-use enrollment invitation for one verified individual. Repeat the invitation for each assigned operator. Enrollment links contain a secret and expire after ten minutes.

```powershell
npm.cmd run admin:operators -- list
npm.cmd run admin:operators -- invite
```

Open the invitation locally under the named person's Windows Hello profile or use their security key. If the issuer is offline, run `npm.cmd run auth:serve` from the Npay root using the Windows account that protects the existing issuer key. Use **Open operator sign-in** in the dashboard and **Copy API session token** on the local issuer page. The review form sends the session to Npay in the request body. Tokens stay out of URLs, browser storage and audit records. The installation does not enroll an operator automatically.

## HTTP contract

The prefix is `/v1/admin/workspace`. All endpoints require the web admin cookie. Commands also require the registered local origin and JSON content type. The server resolves the organization from the authenticated administrator. All amounts in these workflows use AED minor-unit strings. List reads return `{organization,items,nextCursor}` with up to 50 records, newest first. Pass the opaque cursor as the next request's `cursor` query parameter.

| Method and resource | Workflow |
| --- | --- |
| GET wallets | Available and reserved capacity, treasury availability, branches and `mobileAgents` with each enrolled account's wallet mapping. An account with `walletAgentId: null` is available for enrollment. |
| POST wallets/open | Supply accountId, branchId and limitMinor. Exact retries return the same wallet. |
| GET wallets/:id/activity | Latest 50 allocations and 50 reservations, with journal references |
| POST wallets/:agent/allocations/:id | Reuse one UUID when retrying ALLOCATE or RECOVER. Supply operatorToken and amountMinor. For approve or post supply operatorToken and version. |
| GET topups | Merges mobile requests and ledger requests. Each row includes `availableActions`. Ledger rows include allocation state and journal reference. Dashboard rejections include the reason and time. |
| GET topups/:id/evidence | Scoped evidence summary for a ledger request with balances in AED minor units, source, time, fingerprints and journal references |
| POST topups/:id/prepare, approve, post or reject | Supply version and operatorToken. Posting also requires reviewedSnapshotId. A different snapshot on the resulting journal rolls the command back. For rejection supply a reason. Untracked mobile rejection uses the web admin session. |
| GET customers | Masked UIN suffix, assigned agent, verification, consent and latest KYC status |
| GET kyc | Case version, expiry, screening, accepted document sides and passed checks |
| POST kyc/:id/decision | Supply current version, operatorToken, decision and reason. Decisions are APPROVED, CHANGES_REQUIRED or REJECTED. |

Approved allocations require posting before balances change. The existing ledger enforces backing, balances, independent authority and idempotent journals. Each database command and its audit run in one transaction. KYC approval checks the current case, verified documents, identity checks, validity, consent, active agent and holds. Phone OTP is temporarily disabled by `customerPhoneVerificationEnabled` in `backend/api/src/modules/agent-workspace.controller.ts`; submitted phone contacts remain unverified. Compliance can complete the identity review, while the transfer and wallet quote gates continue to require `phone_verified_at`. To restore OTP, change that switch to `true` after Twilio is ready and redeploy the API. The authenticated mobile onboarding configuration endpoint then restores the SMS step in the app. Document contents and full identifiers stay out of the dashboard list API.

## Real customer onboarding flow

The agent app collects customer consent, a real phone number, identity fields and both customer-provided Emirates ID images. It posts the registration with an idempotency key; the API validates the fields and image formats, encrypts the profile, phone and images, and stores the pending KYC case and consent in the dedicated database. The API never marks phone verification complete while its temporary switch is off.

In **Customers** or **KYC review**, an independent compliance operator opens the submitted profile and both images, records each document result, the identity and AML checks, and screening, then approves, requests changes or rejects with a reason. Approval is identity-review status only: a phone-unverified customer remains ineligible for wallet quotes and transfers until real OTP is restored and completed. Migration `033_customer_kyc_phone_pending.sql` stores the unverified state and updates the KYC approval rule without changing the transfer gates.

## Installation and verification

The account schema migration runs at API startup. On the dedicated `npay_local` installation, provision the ledger migrations and explicitly assign the administrator to its ledger organization. Use the organization UUID already verified for this workstation.

```powershell
node backend/scripts/local/connect-admin-workspace.mjs 764c1623-1cee-5934-e447-7c2a5e4163e3
npm.cmd run test:admin-workspace
npm.cmd run build:backend
node --test backend/tests/integration/topup-evidence-transaction.mjs
node --env-file=backend/.env backend/tests/integration/admin-workspace-http.mjs
```

The installer verifies the dedicated container, ledger history, schema checksums and grants. The account login has nine scoped dashboard entry points and five passkey functions. The issuer requires its separate Windows-protected secret for enrollment and session issuance. Operational tables remain private. The database regression uses synthetic rows in one transaction and rolls back. The HTTP smoke opens its own temporary web session on loopback, checks each register and rejected commands, and signs out.
