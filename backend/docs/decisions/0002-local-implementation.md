# ADR 0002 — local implementation

Status: implemented for synthetic local development. Production approval absent.

Two clients remain: Flutter agent source and Next.js master dashboard. They use public HTTP contracts, never backend implementations. Public schemas generate OpenAPI and endpoint inventories; hand-written API clients consume the HTTP surface.

The NestJS API and application-context worker share PostgreSQL. A locked singleton JSONB aggregate supplies a conservative transaction boundary. Each command validates authority, appends SQL journals/audit, projects durable outbox/inbox records, and commits. Reservation contains no network call. Global serialization prevents overspend at the cost of throughput. Financial values use BigInt minor units; canonical JSON hashing survives JSONB key reordering.

SQL journals/audit are append-only; triggers enforce balanced integer journals, unchanged historical records and balances matching SQL journals. Migrations are checksummed. API/worker roles cannot create tables or act as database owners/superusers; audit/reconciliation roles are read-only. API/worker retain broad aggregate visibility. This is not normalized per-customer database row-level authorization; a compromised runtime role is outside the demonstrated security boundary. Normalize/review this before release.

Identity is an explicit mock IdP in local application state: salted scrypt hashes, encrypted MFA secrets, hashed tokens, TOTP, expiry/revocation and rate limiting. It is not an approved external IdP. Mock delivery returns synthetic contact codes/enrollment information to master and proves no real contact ownership. Recovery revokes prior identities/sessions and repeats independent onboarding review and invitation enrollment.

Documents are AES-256-GCM encrypted synthetic SVG fixtures in PostgreSQL. Arbitrary real images are rejected. OCR, government verification and AML are deterministic mocks. Native camera/scanner, real image-quality processing and actual verification are unimplemented. Flutter SDK/native runners are unavailable, so its source is not claimed compiled or accepted.

Provider orders are deterministic mock records with stable references. Unknown retains reserve and queries the existing order. Synthetic webhooks trigger provider lookup and never trust an asserted status. This is not a PhotonPay signing scheme or vendor payload. Commission accrual/settlement are separate versioned accounting journals. A return after settled commission fails closed pending a finance recovery workflow.

Backup rehearsal covers checksummed application tables and identical schema migrations, not physical PostgreSQL backups/PITR or disaster recovery. Checksums detect corruption, not malicious tampering. Protect backups and keys separately. No live/vendor-sandbox access, deployment or real payment is authorized.
