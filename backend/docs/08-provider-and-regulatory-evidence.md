# 08 — Provider evidence and regulatory dependencies

Public sources reviewed 2026-11-30. These do not establish company-specific entitlement.

- PhotonPay announcement, 8 Apr 2026: publicly lists bKash and GCash in its expanded payout network; examples focus on business payouts, not proof of UAE retail remittance permission. https://www.photonpay.com/hk/news/article/photonpay-expands-global-payout-network-to-accelerate-localized-payments-worldwide
- PhotonPay public API docs: payout creation/order lookup, settlement amount and Matrix connected-member transfers are documented. No confirmation that our company is enrolled, that retail wallet payloads match the generic payout schema, or that AED can directly fund BDT/PHP payouts. https://api-doc.photonpay.com/?lang=en
- CBUAE exchange business standards (including 1.2.2, 4.5, 16.9.6): authorization for remittance arrangements/sub-agents, approved premises, and government-supported Emirates ID verification. Applicability and current licensing arrangements must be checked with the licensed entity/qualified compliance counsel. https://rulebook.centralbank.ae/en/rulebook/standards-regulations-regarding-licensing-and-monitoring-exchange-business
- CBUAE regulation, Article 3.5–3.6: digital-only Category IV does not authorize physical outlets or cash-in/cash-out. https://rulebook.centralbank.ae/en/entiresection/6104
- CBUAE AML guidance on customer identity verification: reliable independent verification source for all customers. https://rulebook.centralbank.ae/en/rulebook/32-customer-and-beneficial-owner-identification-and-verification

## Questions for PhotonPay
1. Can our corporate account process UAE-origin consumer remittances to bKash and GCash, with the individual customer identified as sender? What licences/contracts and approvals are needed?
2. Exact wallet channel codes, required sender/beneficiary details, recipient validation, countries/currencies, limits and restrictions.
3. Settlement currency, prefunding/payment rails, balance data, FX quote validity, fees, accepted rate margin and settlement rules. Can AED fund these routes directly or is conversion required?
4. Payout request idempotency, status semantics, webhook verification/replay, returns/refunds and statement/reconciliation endpoints.
5. Approved agent model; optional Matrix eligibility and connected-member onboarding requirements. No separate provider subaccounts assumed.
6. Sandbox credentials and synthetic test cases for both wallet corridors; do not share secret values in chat or Git.

## Decisions requiring owner/compliance approval
- Legal entity/partner model and physical agent permission; whether agents accept cash, bank transfer or other payment methods; custody and settlement of funds.
- Agent-assisted only; approved customer payment collection rail, who authorizes payments, customer consent evidence.
- Internal spending allocation vs approved external subaccounts; accounting/safeguarding classification; treasury backing and currency.
- Identity provider, approved UAE government verification access and AML service; customer KYC fields and retention.
- Hosting jurisdiction, key management, operating limits, pricing/commissions, finance approval thresholds and escalation.
