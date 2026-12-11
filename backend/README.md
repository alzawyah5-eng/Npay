# Backend

Run `npm.cmd run dev` from this directory. Configuration lives in `.env`; see `.env.example` for fields. Local PostgreSQL and admin seed details are required. Real customer onboarding is disabled unless `NPAY_REAL_CUSTOMER_DATA_ENABLED=true`; it also requires a Twilio account SID, auth token and sender (`NPAY_TWILIO_ACCOUNT_SID`, `NPAY_TWILIO_AUTH_TOKEN`, `NPAY_TWILIO_FROM`). US testing can use a valid E.164 Twilio sender for a `+1` recipient; US long-code A2P messaging requires registration. UAE recipients require a Twilio-registered alphanumeric Sender ID of up to 11 ASCII letters, digits or spaces, including at least one letter. The agent can refresh a stored Twilio message status and error code after sending. An accepted request is not proof of carrier delivery. ID and sanctions outcomes are recorded by a compliance reviewer. This checkout's API and database are local-only; the flag does not make it production-ready. The mobile app uses `127.0.0.1:4100` by default; on a USB-connected Android phone run `adb reverse tcp:4100 tcp:4100`. For an HTTPS backend, build with `--dart-define=NPAY_API_URL=https://your-api-host/v1`.

The active entry point is `api/src/main.ts`, which starts `account-main.ts`. Startup creates `npay_app`, applies new numbered migrations from `database/accounts/`, and seeds one admin with a salted scrypt password hash. The database must already exist. Admin seed values are used only when there is no admin.

`api/src/modules/accounts.controller.ts` handles web/mobile login, sessions, admin-only agent onboarding, and pending agent top-up requests. Account migration 014 retains one master admin and allows multiple agents. Emails are unique across roles. The dashboard lists agents through `GET /v1/admin/agents` and creates them through `POST /v1/admin/agent`. Agent web login is denied. Admin mobile login supports onboarding.

`database/onboarding.mjs` validates all onboarding details and four required documents, and stores the profile and document bytes encrypted. Keep the key in `private/` backed up.

Add new account tables through new SQL files in `database/accounts/`. Historical dedicated ledger migrations, packages and worker are retained here; the account server does not start that workflow.

From the workspace root, run `npm.cmd run test:accounts` to verify authentication, onboarding, document encryption, mobile-only agent access and pending top-up requests inside a rolled-back transaction.
