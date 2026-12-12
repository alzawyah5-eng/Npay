# Customer onboarding and KYC

## API contract

All endpoints below require an authenticated Npay session and use the
`npay_accounts` database connection. The API authenticates the human/app
principal before running scoped database commands. Compliance review endpoints
also require a current, separately issued compliance operator session in the
request body; a normal dashboard or mobile API token is not a substitute.

| Method and route | Caller | Request / response | Database boundary |
| --- | --- | --- | --- |
| `GET /v1/mobile/workspace/customer-onboarding/config` | Agent | Returns `enabled` and `phoneVerificationRequired`. | Authenticated agent membership; no decrypted customer data. |
| `POST /v1/mobile/workspace/customers` | Agent | `Idempotency-Key` UUID; `{consent, profile, front, back, revision?}`. Returns `{caseId}`. Both images must be distinct JPEG/PNG images up to 3 MiB. | `mobile_register_customer` atomically creates or revises the customer, case, consent, contact and encrypted document records. Exact retries return the original case. |
| `GET /v1/mobile/workspace/customers` | Agent | Cursor-paged, masked customer list. | Agent/customer ownership enforced by scoped workspace function. |
| `GET /v1/mobile/workspace/customers/:id` | Agent | Returns the caller's customer status and masked summary. | Customer and agent scope checked in database. |
| `GET /v1/mobile/workspace/customers/:id/revision` | Agent | For an open correction, returns authorized profile and document data plus exact corrections. | `mobile_case_revision_data`; agent scope, latest open case and correction state are checked. |
| `POST /v1/mobile/workspace/customers/phone-code` | Agent | `{requestId, phone}` and matching idempotency header. Only active when SMS verification is configured and required. | Phone challenge digest and rate limits are persisted; SMS is sent by the server. |
| `POST /v1/mobile/workspace/customers/phone-code/status` | Agent | `{requestId}`; returns delivery status only. | Caller/request scoped challenge. |
| `POST /v1/mobile/workspace/customers/phone-code/verify` | Agent | `{requestId, phone, code}`. | One-time, expiring challenge; attempt and account limits apply. |
| `GET /v1/admin/workspace/kyc` | Admin/compliance dashboard | Cursor-paged cases, status, masked customer reference and expiry. | `npay_accounts`; scoped KYC review-state function and dashboard ownership checks. |
| `POST /v1/admin/workspace/kyc/:id/mobile-profile` | Compliance operator | `{operatorToken}`; returns decrypted profile only after authorization. | `dashboard_mobile_profile`; audited access; profile key integrity checked before decryption. |
| `POST /v1/admin/workspace/kyc/:id/mobile-document` | Compliance operator | `{operatorToken, side: "front"|"back"}`; returns image and MIME for in-page preview. | `dashboard_mobile_document`; scoped, audited access; digest and encryption context verified before decryption. No public document URL is issued. |
| `POST /v1/admin/workspace/kyc/:id/evidence` | Compliance operator | `{operatorToken, results, reason}`; exactly six checks, each `PASS`, `FAIL` or `REVIEW`. | `dashboard_mobile_review_checklist`; one immutable, versioned evidence record per review action. |
| `POST /v1/admin/workspace/kyc/:id/decision` | Compliance operator | `{operatorToken, version, decision, reason, corrections?}`; decision is `APPROVED`, `REJECTED` or `CHANGES_REQUIRED`. Corrections identify exact profile fields or document sides. | `dashboard_kyc_with_corrections`; database validates status, version, checklist, phone policy and correction scope, and records the audit/notification atomically. |

The exact route registration is in `AgentWorkspaceController` and
`AdminWorkspaceController`; their DTO validation and role checks are the
authoritative contracts. Client errors distinguish invalid input, expired
session, forbidden scope, missing case, conflict/stale version and unavailable
database/key integrity. SQL text and sensitive identity data are not returned.

## Workflow and safeguards

1. The agent enters the customer's profile, records consent and captures both
   identity sides. On-device OCR only proposes field values; it does not verify
   identity. The agent confirms every value.
2. A submission uses one UUID idempotency key. The API validates the profile,
   dates and separate image signatures, verifies the onboarding encryption key,
   encrypts the profile, contact and both images, then creates the KYC case in a
   single database transaction. A duplicate request cannot create another case.
3. Compliance opens the case in the dashboard, authenticates through the local
   operator sign-in for the `compliance` role, previews the protected profile
   and both ID sides in the review screen, and records all six checklist
   results. Pass/fail/review is explicit for each requirement.
4. The reviewer can approve, reject, or request corrections. A correction must
   name at least one exact profile field or ID side. The agent's revision
   endpoint returns only the requested case data and only those named fields or
   images can change. The revised submission creates a new case version; prior
   evidence remains retained.
5. Approval remains subject to persisted checklist, document, expiry, consent,
   screening and applicable phone requirements. An unverified phone remains a
   transfer eligibility blocker even when local onboarding does not require an
   OTP before review. An agent can never approve their own customer's KYC.

Financial eligibility is checked again by the transfer quote/reservation
commands. No KYC decision or mobile UI state alone authorizes a payout.

## Database and roles

Dedicated `npay` financial/identity records and `npay_app` account/session
records are related through scoped links; private image/profile bytes remain
encrypted. Runtime `npay_accounts` has no table-wide customer/document DML and
no owner or `BYPASSRLS` privileges. It receives only the required KYC
function grants in forward migrations 040 and 041. The SECURITY DEFINER
functions are owned by non-login `npay_owner`, use fixed `pg_catalog, pg_temp`
search paths, and are not executable by `PUBLIC`.

Migration 039 was retained and its checksum history was reconciled only after
the existing objects and function bodies were compared against the protected
local backup and database catalog. The forward phone-state correction is in
migration 041; do not edit applied SQL. New schema changes must use forward
migrations and the dedicated migration runner.

## Local verification

From the repository root:

```powershell
npm.cmd run db:migrate
npm.cmd run db:verify
npm.cmd run kyc:db:check
npm.cmd run build:backend
npm.cmd run test:admin-workspace
node --env-file=backend/.env backend/tests/integration/agent-workspace.mjs
node --env-file=backend/.env backend/tests/integration/admin-workspace-http.mjs
```

These checks target the retained local Npay database and use rollback-scoped
synthetic fixtures. A live device check and a human compliance passkey sign-in
are separate from automated verification.
