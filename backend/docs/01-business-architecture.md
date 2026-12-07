# 01 — Business and system architecture

## Confirmed requirements
- Exactly two applications: agent Flutter app and master web dashboard. Customers do not log in; authorized agents handle registration and transfers on their behalf. Agents may request top-ups, and master administrators can allocate funds proactively.
- Npay is a separate project. The company owns a single PhotonPay account, controlled through the master administration portal; no individual agent receives provider credentials.
- Initial requested routes: UAE → Bangladesh, BDT to bKash; UAE → Philippines, PHP to GCash. Provider network support is public; actual account entitlement, consumer-remittance use and funding currency are unresolved.
- Physically onboard agents. Master administrators create agent accounts linked to verified email and mobile, allocate funds to their internal agent wallets, and control limits and status.
- New customers must provide Emirates ID information manually and scan both sides. OCR assists data entry; authoritative verification and compliance approval are mandatory before real payout.

## Proposed architecture (not yet approved)
```mermaid
flowchart TD
  A[Master admin web] --> B[Npay API]
  C[Agent Flutter mobile app] --> B
  B --> E[(PostgreSQL)]
  B --> F[Private KYC storage]
  B --> G[Government identity verification adapter]
  B --> H[Durable outbox]
  H --> I[Worker / provider adapter]
  I --> J[PhotonPay company account]
  J --> K[bKash / BDT]
  J --> L[GCash / PHP]
  J --> M[Authenticated webhook inbox / status polling]
  M --> B
```

Begin with a modular monolith and one transactionally consistent database, not distributed microservices. Keep external adapters outside domain logic. Web and mobile clients use only authorized Npay APIs. No client can call PhotonPay. Use a durable SQL outbox to avoid coupling ledger commits to network calls. Queue infrastructure can be added without weakening that invariant.

## Authority and operations
- Master owner: organization settings, role administration, agent onboarding oversight, emergency halt. No bypass of financial dual approval or KYC.
- Treasury maker/checker: confirm funding evidence; request/approve allocations and recoveries. Different named people for maker and checker. No shared accounts.
- Compliance officer: verify KYC cases, review screening and restrictions; no authority to create money or modify journals.
- Agent manager: onboard and suspend agents; no ability to approve own treasury request.
- Agent operator: own agent and assigned customers only; collect required customer details, submit KYC and authorized transfer requests, view own wallet/receipts. Separate named logins for each operator.
- Customer: an identified sender served by an authorized agent, not an application principal. The customer confirms identity information, beneficiary and exact quote through an approved assisted consent process and receives a receipt.
- Auditor/support: purpose-limited read permissions, masked identity fields, no financial mutation.

## Agent onboarding
Physical due diligence → record individual/business and authorization evidence → maker/checker approval → invitation linked to verified email/phone → one-time activation and agent-chosen password + MFA → assign location, corridor and limits → activate → authorized allocation. Suspend immediately revokes sessions and blocks new operations, while preserving obligations and reconciliation.

## Customer flow
New or existing customer identified → verify phone → enter identity fields and capture front/back of Emirates ID → private document upload → OCR and review mismatches → authorized government verification → screening and compliance review → verified customer/UIN → beneficiary name and wallet number → quote and customer consent → confirm approved source-of-funds/payment evidence → reserve spending capacity → authorized worker sends provider payout → authoritative status → receipt, ledger, reconciliation. Agent acts in a recorded service capacity; customer remains the identified sender. Do not assume an agent can pay on a customer's behalf outside approved rules.

## Operating boundary
The agent's Npay wallet is proposed as an internal spending allocation, not a stored-value consumer wallet, independent bank account or permission to collect cash. Physical onboarding is not a regulatory authorization. Cash collection, separate provider subaccounts and actual customer payment rails are disabled until approvals. Customer self-service is out of scope. Use synthetic accounts and IDs only in local development.

## Top-up workflow
Agent requests an amount (optional); treasury can also initiate a direct allocation. Dashboard shows request, current available/reserved balances, company unallocated capacity, external balance currency and freshness. Named maker and independent checker authorize the allocation with verified backing. Ledger posts once atomically; the agent app refreshes the balance and sees the reference. Reject unbacked, stale, duplicate or unauthorized allocations. Recover only unused funds, never pending reserves. An internal top-up is not evidence that external provider funds have moved.
