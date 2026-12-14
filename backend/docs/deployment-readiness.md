# Npay admin deployment readiness

## Current architecture

- `master-admin` is a Next.js 16 App Router application. It calls `/v1/admin/*` on its own origin; `next.config.mjs` forwards those requests to `NPAY_API_ORIGIN`.
- `backend/api` is a Node.js 24+ NestJS/Express API using `pg` and PostgreSQL 17. The dashboard session is an `httpOnly`, `SameSite=Strict` cookie. Production cookies now set `Secure`, and the API accepts the configured `NPAY_ADMIN_ORIGIN`.
- The API and financial/identity services share a PostgreSQL database with separate least-privilege logins. Local startup scripts provision the roles and schemas.
- This change adds a staging-only Cloudflare Worker config for the web tier. It uses the `workers.dev` hostname and defines no custom domain or route. There is still no backend/database deployment manifest. `backend/.env` is ignored and must never be uploaded as a deployment artifact.

## Hosting decision

Cloudflare Workers can run this Next.js 16 App Router frontend through OpenNext. The Cloudflare Worker preview and dry-run build have both succeeded locally. The worker can proxy its same-origin `/v1/admin/*` calls to a separately hosted API. The existing NestJS API and database setup are not ready to run on Cloudflare Workers: they use a long-lived Node/Postgres pool, loopback-only database URLs, and database identity assertions tied to the local environment. Cloudflare currently recommends vinext for new Next.js projects; OpenNext was chosen here because it supports this existing Next.js 16 app without replacing the framework. See the [Cloudflare OpenNext guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) and [OpenNext version support](https://opennext.js.org/cloudflare).

For a complete isolated Npay staging environment, use a managed Node.js host for the NestJS API and a private managed PostgreSQL 17 database in the same region. Render is one suitable option because it supports Node web services, private service networking, and private Postgres connectivity. The Next.js web tier can run on Cloudflare Workers or the same Node host. Keep staging on provider-provided hostnames; do not add or change DNS records as part of this preparation.

## Fail-closed deployment blockers

The current backend is intentionally local-only. `backend/database/accounts.mjs` requires `NPAY_ENV=local`, database `npay_local`, role `npay_accounts`, and `127.0.0.1:5433`. `backend/database/target.mjs` enforces loopback Postgres and local mock modes for every dedicated role. Existing account and dedicated SQL migrations also contain `npay_local` assertions. Do not bypass these checks or point a deployment at the workstation database. A separate staging database is not currently a supported target; the checks and migration chain need an explicit, reviewed staging mode before the API can start on hosted infrastructure.

The frontend and API deployment settings prepared in this change are not, by themselves, a complete deployment. The current API cannot yet connect to a remote staging database. The Next.js production build passed. Its local production server and the Cloudflare Worker preview both returned HTTP 200 with the expected `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` headers. `wrangler deploy --dry-run` completed at 5.28 MiB total and 1.12 MiB gzip. The preview used the non-routable `npay-deployment-test.invalid` API origin; no API sign-in or database calls were made. OpenNext warned that Windows is not fully supported and recommends WSL; Wrangler also fell back to a placeholder `Request.cf` object after a local metadata timeout. Recheck the Worker preview under WSL or Linux before a real Cloudflare deploy. The API was not started against the workstation database.

## Staging safety profile

Provision a new empty database and new credentials. Never copy the workstation `.env`, local database, customer records, onboarding documents, or provider production credentials into staging. Before enabling any backend staging profile, require all of the following:

- `NPAY_PROVIDER_MODE=mock`
- `NPAY_ID_VERIFICATION_MODE=mock`
- `NPAY_LIVE_PAYOUTS_ENABLED=false`
- `NPAY_AGENT_CASH_COLLECTION_ENABLED=false`
- `NPAY_NONPROD_PHONE_TRANSFER_BYPASS=false` (or unset)
- no PhotonPay production credentials, Twilio credentials, production route bindings, or production provider endpoints
- a distinct staging database and separate runtime/migration roles

Use a new staging admin account. A blank database may be seeded from `NPAY_ADMIN_NAME`, `NPAY_ADMIN_EMAIL`, and a generated `NPAY_ADMIN_PASSWORD`; do not reuse workstation credentials.

## Required configuration and infrastructure

### Admin web service

- `NPAY_API_ORIGIN`: bare HTTPS origin for the staging API, set at build time. The Next.js rewrite embeds this target in the build; build separately for each environment.
- `NPAY_BIND_HOST=0.0.0.0` and the host-provided `PORT` at runtime.
- Set `NPAY_PUBLIC_SUPPORT_EMAIL` only to a monitored public support address.

### API service

- `NPAY_ADMIN_ORIGIN`: exact HTTPS origin serving the admin dashboard; required for browser-origin checks in production.
- `NPAY_BIND_HOST=0.0.0.0` and the host-provided `PORT`.
- A separate PostgreSQL 17 staging instance, reachable privately with TLS, plus the restricted account, API, worker, reconciler, auditor, and migration connections required by enabled services. The current variables include `N_PAY_DB_URL`, `NPAY_DATABASE_URL`, `NPAY_WORKER_DATABASE_URL`, `NPAY_MIGRATION_DATABASE_URL`, `NPAY_RECONCILER_DATABASE_URL`, and `NPAY_AUDITOR_DATABASE_URL`; these are not yet accepted as remote staging URLs.
- Staging-only `agent-onboarding-v1.key` and `payout-wallet-hmac-v1.key` files, plus `NPAY_LOOKUP_KEY`, generated specifically for the staging environment. Persist or mount those keys through the host's secret mechanism; never copy the workstation `backend/private/` directory or place secrets in frontend build variables.
- A host account with service and database provisioning access. Wrangler is installed and reports an authenticated Cloudflare session on this workstation. No Worker deployment has been sent. A Node host account and a separate PostgreSQL staging instance/credentials are still required for a functional Npay environment.

### Domain

The requested production hostname is not activated by this preparation. Attaching `https://npay.nukhbapay.com` requires a DNS change or an already-existing compatible record. Existing DNS was not inspected or modified. A staging URL can use the host's temporary hostname without touching DNS.

## Checks to run after staging support exists

1. Apply the full account and dedicated migration chains to the new empty staging database; verify checksums, roles, grants, RLS, and TLS.
2. Start the API and web service with the staging-only safety profile above; confirm health checks and secure cookie flags.
3. Sign in with the staging admin, reload the session, sign out, and verify unauthenticated requests are rejected.
4. Exercise read-only dashboard registers and the isolated sample workspace. Verify that payout, provider dispatch, SMS, and cash-collection paths cannot reach production services.
5. Keep production domain and DNS activation as a separate operation after the staging deployment passes review.

The admin production dependency audit and the complete dependency audit both reported zero vulnerabilities after pinning the vulnerable transitive Terser dependency to a patched release. The Cloudflare test commands are `npm run cf:preview` and `npm exec -- wrangler deploy --dry-run`; `npm run cf:deploy` is configured but has not been invoked.
