# 11 — Two application screen and permission map

## Agent Flutter app
- Activation/login: verified email or phone, one-time invitation, own password and MFA; reset, sign out.
- Home: available and reserved wallet capacity, recent activity, Send money, New customer, Request top-up.
- Customers: search authorized customers, create, contact verification, consent, KYC status and correction workflow.
- Emirates ID: manual legal name/number/DOB/nationality/issue/expiry; capture both sides; quality checks, OCR suggestion review, secure upload; show verification/approval status.
- Send money: choose existing or approved new customer, Bangladesh bKash or Philippines GCash, beneficiary details, amount, rate, fees, recipient amount, quote expiry, customer confirmation, approved payment evidence, submit and track. Agent cannot approve own KYC, edit rates or force provider success.
- Wallet: available/reserved, posted top-ups, deductions, journal history, request top-up and request status. No peer transfers, withdrawals or editable balances.
- History/receipts: own transactions and appropriate receipts; pending/unknown/failed states clearly distinguished.
- Profile: security, account details, assistance; no provider keys or sensitive customer images cached.

## Master web dashboard
- Overview: agents active/suspended, actual PhotonPay balance by currency/as-of, internal treasury, allocated/reserved capacity, transfers and alerts.
- Agents: create, record onboarding evidence, send invite, activate/suspend, limits, allowed corridors, reset access and audit.
- Treasury and agent wallets: view all scoped balances, top-up requests, direct allocations, approve/reject, post, recover unused allocations, funding evidence and immutable histories.
- Customer and KYC: scoped search, document review with audited access, approve/request correction/reject and risk review.
- Transfers: filter by agent, corridor, date and state; inspect quote, payment evidence, provider reference, reconciliation and receipt. No manual completed status or forced release of unknown outcome.
- Pricing/commissions: versioned approved policies and fee reporting. Reports and reconciliation: export least-privilege masked data, exceptions and settlement review.
- Provider settings: capability and balance status, safe sync actions, secret reference only. Staff/security: named roles, permissions, MFA and audit.

## Authority boundaries
Master owner manages organization and staff but cannot bypass maker/checker or compliance. Treasury maker initiates funding; different checker approves. Agent manager performs onboarding and suspensions. Compliance reviewer handles KYC/risk. Agent operator serves assigned customers and submits transfers within assigned wallet and limits. Auditor/support access is read-only and purpose-limited. UI hides forbidden actions; backend and database enforce authority independently. Customers are records, not login principals.
