# Backend

Run `npm.cmd run dev` from this directory. Configuration lives in `.env`; see `.env.example` for fields. Only local PostgreSQL, admin seed details and optional PhotonPay credentials are needed.

The active entry point is `api/src/main.ts`, which starts `account-main.ts`. Startup creates `npay_app`, applies new numbered migrations from `database/accounts/`, and seeds one admin with a salted scrypt password hash. The database must already exist. Admin seed values are used only when there is no admin.

`api/src/modules/accounts.controller.ts` handles web/mobile login, sessions, admin-only agent onboarding, and pending agent top-up requests. One admin and one agent are enforced by database constraints. Agent web login is denied. Admin mobile login supports onboarding.

`database/onboarding.mjs` validates all onboarding details and four required documents, and stores the profile and document bytes encrypted. Keep the key in `private/` backed up.

Add new account tables through new SQL files in `database/accounts/`. Historical dedicated ledger migrations, packages and worker are retained here; the account server does not start that workflow.

From the workspace root, run `npm.cmd run test:accounts` to verify authentication, onboarding, document encryption, mobile-only agent access and pending top-up requests inside a rolled-back transaction.
