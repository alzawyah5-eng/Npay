# Npay API

NestJS API entrypoint and application modules live under `src/modules/`. Share domain, configuration, security and adapter logic from `../packages/`, and database access from `../database/`. Backend-only responsibilities include authentication, agent and customer authorization, KYC, treasury, wallet funding, ledger posting, quotes, transfers, reconciliation and audit.

Configuration loads from `backend/.env`. Build with the root build command, then run `npm.cmd run dev:api` from Npay. Current dispatch lives in `src/modules/application.controller.ts`; feature directory READMEs are planning placeholders. See `../../docs/12-local-delivery-report.md` and the public `../packages/contracts/openapi.json`. Synthetic-only; no verified vendor implementation.
