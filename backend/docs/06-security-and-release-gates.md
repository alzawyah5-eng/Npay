# 06 — Security and release gates

Default deny. No guarantee of zero risk; controls and independent verification are mandatory.

- Separate local, staging and production identities, databases, cloud accounts/configurations and secrets. No reuse of NukhbaPay/Z8/ZUX credentials. No production endpoint or secret in scaffold. Fail closed on missing config; prohibit live payout, real customer data and agent cash collection in local/mock modes.
- All human accounts named; MFA, short-lived sessions, revocation, server-side role + object authorization, least privilege, step-up for high-risk commands and dual control for money movements. Master owner cannot bypass financial and compliance rules.
- Private networks, TLS, managed keys/secrets, restricted outbound provider network, no open redirects, authenticated webhooks with replay defense, credential rotation and incident kill switch. Exact provider signing scheme must come from approved contract.
- Encrypt KYC data, segregate access, log sensitive access (not contents), isolate upload processing, rate limit, prevent IDOR, SQL injection, XSS, CSRF, enumeration and brute force; automated dependency/secret scans.
- Financial integrity: no floating-point money, no negative capacity, no unbacked allocations, no duplicate payout, no blind retry on timeout, immutable journals, daily reconciliation and freeze-on-break.
- Backup and restore rehearsal, disaster recovery, monitoring, fraud/AML escalation and incident response. Audit tamper resistance and retention approved before launch.

## Production NO-GO until signed evidence
1. Confirm the licensed UAE operating model, partner responsibilities, physical locations and agent appointment/permissions, cash handling and safeguarding arrangements.
2. Written PhotonPay account approval for consumer remittances/third-party senders, both wallet corridors, settlement currencies, funding/fee/quote rules and required APIs, webhook security and return/reversal semantics.
3. Approved identity verification, AML/sanctions/PEP screening, customer KYC retention and privacy policies.
4. Finance-approved ledger, agent wallet nature, customer collection/settlement, liquidity/FX and reconciliation policy.
5. Independent security assessment, adversarial tests, provider sandbox acceptance, finance reconciliation, backup restoration, operational sign-off and explicit production authorization.

Until then: synthetic local mocks only; sandbox requires separate approval; no real KYC files, customer payments or transfers. No live configuration switch may override missing approvals.
