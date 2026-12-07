# 07 — Complete project delivery and acceptance

Deliver both clients, backend API, database, worker, tests and operating instructions as a single integrated application. The following are completion criteria, not separately approved implementation stages.

| Area | Required complete local functionality |
|---|---|
| Secure environment | Independent repository, pinned toolchain, reproducible startup, disposable PostgreSQL, checked migrations, safe configuration and health/readiness |
| Agent identity | Named accounts, physical onboarding record, expiring activation, verified email/phone, MFA, scope enforcement, suspension and session revocation |
| Master web dashboard | Agent lifecycle, treasury and external balance, top-ups and recovery, customers, KYC, transfers, pricing, commission, reports, reconciliation, audit |
| Agent Flutter app | Login, home, scoped customers, front/back ID capture, manual fields, review and consent, beneficiaries, exact quotes, transfer, wallet, top-up requests, receipts, profile |
| Finance | Append-only balanced ledger, verified synthetic backing, funding intent, independent approval, posting, recovery, reservation, safe reversal, commission under versioned policy |
| KYC and AML | Encrypted private documents, manual/OCR comparison, mock authoritative verification, screening and independent review; no real IDs |
| Transfer orchestration | Both mock corridors, consent/payment evidence, server-calculated quote, transactional reservation/outbox, durable provider status, receipts, unknown and return/refund handling |
| Operations | Reconciliation, freeze on discrepancies, safe notification, reports and audit, backup/restore rehearsal, documented runbooks |
| Release | Full build, lint, typecheck and test evidence; external provider and regulatory gates remain NO-GO until satisfied |

## Acceptance scenarios
- Master staff create an agent, issue an activation invitation, agent verifies contacts and sets own password/MFA; suspend and revoke all active sessions. No customer login exists.
- Master records verified synthetic backing, assigns AED 1,000 to an agent through maker/checker; app displays 1,000 available. Agent requests another top-up; request alone cannot credit. Posting after approval changes both treasury and agent balances exactly once.
- Agent A registers a synthetic customer, enters Emirates ID fields, captures both synthetic ID sides, submits for verification; compliance reviewer resolves mismatch or approves correct evidence. Agent B cannot access the identity or document.
- Execute one synthetic bKash and one GCash transfer, including customer consent, payment evidence, quote expiry and exact currency arithmetic. Reserve capacity atomically and reconcile confirmed debit. Show receipt only when the authoritative state warrants it.
- Duplicate commands and webhooks, concurrent spend attempts, insufficient backing, stale snapshot, self-approval, expired KYC/quote, suspended agents, changed beneficiary, missing payment evidence and unauthorized reads all fail safely.
- Simulate timeout after submit, worker crash, duplicate and late events: no duplicate payout, unknown stays reserved. Verified no-debit failure releases once; verified returns/refunds use compensating entries; mismatch freezes affected new operations.
- Test upload scope, file validation, PII/log redaction, authentication, session expiry, rate limits, backup restore and runtime database grants. Local environment rejects production endpoints, credentials and real-money operation.
- Independently verify both UI builds, API/worker builds and end-to-end synthetic scenarios; report exact commands, results and anything not run. No live access or real-money production approval is implied.
