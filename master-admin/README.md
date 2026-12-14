# Npay master administrator

The master-admin web application uses React and the Next.js App Router. Open **http://127.0.0.1:3000**. The connected dashboard uses the same-origin administrator cookie and the existing Npay accounts API on port 4100.

## Local commands

Run these commands in PowerShell from the Npay repository root.

```powershell
npm.cmd run dev:api
```

In a second terminal:

```powershell
npm.cmd run dev:admin
```

For a production-style local build, stop the development frontend, run `npm.cmd --prefix master-admin run build`, then `npm.cmd --prefix master-admin run start`. The backend accepts mutations from the registered local admin origin on port 3000.

```powershell
npm.cmd --prefix master-admin run lint
npm.cmd --prefix master-admin run typecheck
npm.cmd --prefix master-admin run build
npm.cmd --prefix master-admin run test:browser
```

Playwright tests run against the built frontend. The seeded sign-in smoke reads the existing backend environment on the workstation and requires the dedicated API. The connected operations smoke reads all four registers through the running backend. Mutation workflows use isolated browser fixtures. If installing dependencies on a fresh machine, run `npm.cmd --prefix master-admin ci` and install Chromium for the Playwright version in master-admin.

## Workspaces

**Connected workspace.** Sign in with the seeded master administrator. In **Agents**, **Add agent** opens four-step onboarding. Each successful submission creates a separate mobile login and adds the agent to the searchable directory. Transfers displays provider observations, indicative drafts, qualification details, independent checker decisions and the original-reference recovery action. Reconciliation and Pricing expose sandbox provider monitoring. Reports downloads a masked CSV of the loaded observations. Staff & security identifies the current operator and shows attributable provider audit observations when available.

**Sample workspace.** Choose **Open sample workspace** from sign-in or from an operation awaiting an admin contract. The amber workspace indicator identifies fictional records. An internal request and its approval and posting are distinct steps. The same reviewer cannot approve a request they created. Closing the sample or reloading the page discards all sample changes. Sample workflows do not use backend commands, upload documents or submit transfers. Only the language preference is stored in local storage.

## Screen and API coverage

Reference frame IDs are from `Npay/frontend/design/screen-manifest.json` in the supplied Npay implementation pack. The editable desktop SVGs and palette are the visual references. The sign-in view, sandbox monitoring and trial controls extend that design. All icons are local SVGs. Typography uses Open Sans and Noto Sans Arabic when installed, with Segoe UI and system fallbacks.

| Frames | Dashboard feature | Connected contract or remaining dependency |
| --- | --- | --- |
| D01 | Overview, time-binned activity, attention queues, recent transfers | Agent and provider monitoring reads; internal treasury figures require a scoped treasury read |
| D02–D03 | Agent directory and detailed four-step onboarding | GET/POST agent, including the four documents and mobile sign-in credential; managing status and policy assignments requires an agent-management contract |
| D04 | Wallets, allocation requests and unused capacity recovery | Connected AED balances, wallet opening, allocation and recovery requests, reservations and posted journal history |
| D05–D06 | Top-up register, approval, rejection and posting | Mobile and ledger inbox, maker preparation, independent approval, posting and reasoned rejection |
| D07–D08 | Customers, KYC review, evidence comparison and decisions | Connected masked directory, evidence summaries and versioned compliance decisions |
| D09–D10 | Transfer register, status detail, review, receipt and retained reservation | Finxplor drafts, binding, trial and monitoring; a downloadable settlement receipt requires an authoritative receipt endpoint |
| D11 | Reconciliation, alerts, investigation and held transactions | Monitoring and payout-verification alerts; resolving holds needs reviewed reconciliation evidence and commands |
| D12 | Pricing, corridor eligibility and version review | Read-only provider currencies, rates and routes; local policy approval is illustrated in the sample |
| D13 | Commissions and reports | CSV of loaded provider observations; commission accruals, settlement evidence and organization-wide exports need scoped reporting APIs |
| D14 | Staff, sessions and audit | Current named account, sign-out and provider audit; staff lifecycle and other-session revocation require an identity-management API |

Authenticated browser requests are limited to the existing `/v1/admin` namespace. Account operations use `me`, `login`, `logout` and `agent`. Transfer operations use `finxplor/drafts`, `finxplor/drafts/monitoring`, and the existing per-draft `review`, `trial` and `binding` resources. Alerts use `payout-verification/alerts`. Wallets, top-up requests, customers and KYC use the scoped admin workspace API. Funding and KYC decisions require named operator sessions. [Setup and API contract](../backend/docs/admin-workspace.md)

Financial amounts use integer minor-unit strings. Sample arithmetic uses BigInt. The connected dashboard displays the provider's last observation and time; final fees, posted funds and receiving amounts depend on evidence reported by the server. Dates on the operational register use Asia/Dubai. Provider codes and references retain their original spelling. The main workspace, sample workflows and onboarding support Arabic RTL; provider diagnostics and provider-specific decision details retain English technical labels.


## Verification

On 7 December 2026 the production-style Next.js build, TypeScript check and React lint passed. All 15 Chromium browser tests passed, including a signed-in read of all four operational registers and a fixture-driven wallet, funding and KYC review. The rollback-only PostgreSQL suite passed 23 assertions. The seeded master administrator signed in, restored the session after reload and signed out through the running Npay API. Agent onboarding and Finxplor review/reservation used intercepted API fixtures. Other tests covered sample approval versus posting, blocked self-approval, document-view audit, unknown transfer outcomes, filtered CSV download, pricing version approval, sample session revocation, expired sessions and Arabic RTL navigation. Browser checks covered 360, 768, 1024 and 1440 pixels. The overview was inspected at phone and desktop widths against the supplied desktop layout.
## Public agent pages

The web app serves `/privacy`, `/terms` and `/delete-account` without an admin session. To publish a direct email contact on the deletion page, set `NPAY_PUBLIC_SUPPORT_EMAIL` to the monitored public support mailbox in the web build environment. The page also explains how to request deletion through the administrator who onboarded the agent. In the mobile app, agents can submit the request from Profile and receive a support reference.
