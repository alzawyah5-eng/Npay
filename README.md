# Npay

## Local transfer sandbox

Run `npm.cmd run sandbox`, then open http://127.0.0.1:4200. This separate browser demo exercises the existing transfer engine for bKash and GCash: synthetic sender preparation, quote review, consent, transfer completion, receipt and wallet reconciliation. Start with AED 1,000 of simulated capacity. Two AED 100 transfers with AED 5 fees leave AED 790. Rates and financial evidence are synthetic. State stays in memory and resets on restart. The fixture clock is fixed at 30 November 2026; receipt timestamps reflect that clock.

`npm.cmd run sandbox:rehearse` runs both corridors without a browser or database. `npm.cmd run sandbox:check` checks the separately configured PhotonPay sandbox without network calls and reports missing configuration. It requires local access to `backend/.env`. Neither command enables production payouts. See [the environment assessment](backend/docs/sandbox-assessment.md) for provider blockers and verification scope.

The workspace contains three project folders: `backend`, `master-admin`, and `agent-mobile`. Root files provide shared commands and documentation.

## Start locally

Configure `backend/.env`:

```dotenv
NPAY_ENV=local
N_PAY_DB_URL=postgresql://npay_accounts:REPLACE_ME@127.0.0.1:5433/npay_local
NPAY_ADMIN_NAME=Your name
NPAY_ADMIN_EMAIL=admin@example.com
NPAY_ADMIN_PASSWORD=choose-a-password-at-least-8-characters
```

Use the existing Npay account connection from the protected backend environment. The API checks the database name, role and port before startup. Both providers' credentials belong in the backend.

```powershell
npm.cmd run dev:api
npm.cmd run dev:admin
```

Open http://localhost:3000. Backend health: http://127.0.0.1:4100/v1/health.

Backend startup creates the application schema, applies pending SQL files from `backend/database/accounts/` in order, and seeds one admin if none exists. Add each new table through a new numbered migration in that directory. Existing migration files are checksum verified. Restarting preserves the existing admin and password hash; seed values are used on first startup only.

## Current flow

The master admin can add multiple agents from **Agents → Add agent** in the web dashboard. Required onboarding details are full name, email, mobile number, nationality, Emirates ID number and expiry, address, company/shop name, trade license number and expiry, and business address. Upload Emirates ID front and back, trade license, and signed agent agreement (PDF, JPEG or PNG, up to 2 MiB each). The admin sets the agent password and shares the credentials directly.

The agent signs in on mobile only. In **Send money**, Bangladesh, Pakistan and India use Finxplor sandbox transfer options. Choose an institution and delivery method, enter a USD source amount, and save the provider estimate. The agent can reopen saved drafts and check submission requirements. The master admin can review or decline them. The Philippines retains its existing GCash draft. Wallet top-up records a pending request.

Finxplor quotes are indicative. For a permitted currency pair, the app displays listed institutions with **Estimate only** when destination permission is unverified. **Get estimate** retrieves a provider estimate. Creating a draft still requires verified destination permission. Run `npm.cmd run test:finxplor` for the synthetic HTTP rehearsal or add `-- --sandbox-reads` to check account-specific availability. See the [qualification results](backend/docs/providers/finxplor/qualification.md) and [operations guide](backend/docs/providers/finxplor/operations.md).

In **Send money**, open any country and select **Practice a transfer** to walk through choosing a method, reviewing the sample fee and receiving amount, confirming, and viewing the practice receipt. The signed-in session has USD 100 and AED 100 in simulated funds. Practice uses fixed illustrative rates on the phone. Signing out or restarting clears the practice balances and receipts.

## Project structure

- `backend/api/src/`: NestJS startup and account endpoints.
- `backend/database/accounts/`: active startup migrations.
- `backend/database/accounts.mjs`, `onboarding.mjs`: database bootstrap, password hashing, onboarding persistence.
- `backend/packages/provider-photonpay/`: provider connector.
- `backend/tests/`: API and database checks.
- `backend/private/`: local secrets and onboarding encryption key.
- `master-admin/src/app/`: web pages and layout.
- `master-admin/src/features/`: account API and agent onboarding form.
- `agent-mobile/lib/features/`: feature folders with `bloc/`, `data/`, and `presentation/` where needed.
- `agent-mobile/lib/core/`: HTTP and shared infrastructure.
- `agent-mobile/lib/shared/`: shared widgets.

Existing ledger/worker code remains under backend for reference and is not started by the account API. Flutter uses BLoC for sessions and Cubits for onboarding and top-up state.

Passwords use salted scrypt hashes. Agent profile and documents use AES-256-GCM encryption. Back up `backend/private/agent-onboarding-v1.key` separately from the database.

## Verify

```powershell
npm.cmd run test:accounts
npm.cmd run typecheck
npm.cmd run test:browser
```

From `agent-mobile`, run `flutter analyze`, `flutter test`, then `flutter run`. For a physical Android phone, run `adb -d reverse tcp:4100 tcp:4100` after connecting it by USB. The emulator uses its built-in host address. See [mobile setup](agent-mobile/README.md).
