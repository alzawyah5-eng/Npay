# ADR 0001 — Initial boundaries
Status: proposed, pending owner review.

- Independent repo, modular monolith, durable database outbox and isolated provider adapter.
- One company PhotonPay account. Agent wallets are internal spending allocations against verified backing; no external subaccount or cash authorization assumed.
- Named agent accounts, single-use activation and MFA, no reusable admin-generated passwords.
- Emirates ID manual entry plus both-side capture, authoritative government verification and compliance decision required.
- Two clients only: Flutter agent mobile app and master web dashboard. Customers have no app or login. Agent-assisted real payments disabled until approved rail and authorization. Synthetic local development only.
- Proposed technology is not yet selected by owner; production and any vendor sandbox access require separate authorization.
