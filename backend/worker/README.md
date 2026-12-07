# Npay Worker

Background jobs live under `src/jobs/`: payout submission, provider status, webhook processing, reconciliation and notifications. Reuse backend domain, security, provider and database modules. Process durable outbox/inbox records; client applications do not submit directly to PhotonPay.

See `../../docs/02-financial-ledger.md`, `../../docs/09-state-machines.md` and the complete build instruction. Scaffold only.
