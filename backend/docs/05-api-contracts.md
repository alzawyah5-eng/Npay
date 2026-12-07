# 05 — Proposed Npay API surface (not PhotonPay endpoints)

All paths use `/v1`; authenticate, authorize object ownership, validate payloads, enforce rate limits, mask PII, log correlation IDs. Mutations use stable idempotency keys where applicable. Financial writes are commands, never generic balance PATCH operations. Requests do not accept client-asserted authority, prices, KYC approval or provider status.

| Area | Method and path | Purpose |
|---|---|---|
| Identity | GET /me | Current scoped principal |
| Admin | POST /admin/agents | Create pending agent |
| Admin | POST /admin/agents/:id/activation-invites | Single-use invitation |
| Admin | POST /admin/agents/:id/activate | Approve activation under role/policy |
| Admin | POST /admin/agents/:id/suspend | Revoke access, stop new payouts |
| Treasury | GET /treasury/balances | External and internal balances, distinct freshness |
| Treasury | POST /treasury/allocations | Request allocation/recovery |
| Treasury | POST /treasury/allocations/:id/approve | Separate checker authorization |
| Agent | GET /agent/wallet | Own available/reserved capacity |
| Agent | GET /agent/wallet/journals | Scoped wallet history |
| Agent | POST /agent/top-up-requests | Request additional allocation; no balance change |
| Agent | GET /agent/top-up-requests | Own requests and posting status |
| Treasury | GET /treasury/top-up-requests | Monitor and filter agent requests |
| Treasury | POST /treasury/top-up-requests/:id/reject | Record authorized rejection |
| Treasury | POST /treasury/top-up-requests/:id/allocations | Create funding intent from request |
| Treasury | POST /treasury/allocations/:id/post | Post approved allocation once, with backing recheck |
| Agent customer service | GET /customers | Search assigned customers without cross-agent leakage |
| Agent customer service | POST /customers | Create scoped customer profile (no login) |
| KYC | POST /customers/:id/kyc-cases | Start revision |
| KYC | POST /kyc-cases/:id/document-uploads | Authorize private front/back upload |
| KYC | POST /kyc-cases/:id/submit | Submit evidence for checks |
| Compliance | POST /compliance/kyc-cases/:id/decisions | Authorized recorded decision |
| Beneficiary | POST /customers/:id/beneficiaries | Create verified input record |
| Quote | POST /quotes | Server-calculated exact quote |
| Transfer | POST /transfers | Create intent and reserve only if all checks pass |
| Transfer | GET /transfers/:id | Scoped authoritative transfer state |
| Transfer | GET /transfers/:id/receipt | Authorized receipt view |
| Provider | POST /webhooks/photonpay | Authenticate vendor callbacks; durable inbox |
| Reconciliation | POST /reconciliation/runs | Privileged reconciliation request |

Provider interface (internal abstraction only): getCapabilities, getBalanceSnapshot, quotePayout, submitPayout, queryPayout, listStatementEntries, verifyWebhook. Exact vendor wallet channel IDs, authentication, signature verification, quote contract, return/refund and idempotency semantics are pending. No fake endpoints or production credentials. Mock adapter must be deterministic, test timeouts, duplicate/late events and failures, and be impossible to use for real money.
