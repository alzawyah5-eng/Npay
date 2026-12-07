# Local sandbox operator sign-in

Npay's local issuer runs on this Windows PC at `http://localhost:4110`. It uses a discoverable passkey with authenticator user verification. The API listens on `http://127.0.0.1:4100`. Both connect to the dedicated `npay_local` database. Operator enrollment and sign-in work before a PhotonPay wallet route is configured.

## Enroll and sign in

1. A trusted Npay administrator runs `npm.cmd run auth:invite` from the Npay project in interactive PowerShell. Select the existing membership and enter the verified person's name. The list distinguishes the maker, the checker and each agent. Assign the finance roles to different people.
2. The intended operator opens the private invitation on this PC within ten minutes, clicks **Enroll passkey**, and completes Windows Hello or uses their own security key. Use a current Edge or Chrome browser. The invitation is single-use. Its secret is carried in the URL fragment and cleared from the address bar.
3. Click **Sign in with a passkey** and complete verification. Subsequent sign-ins start at `http://localhost:4110`. The page displays the role and expiry. **Copy API session token** puts the temporary bearer on the clipboard when needed for a local API call. **Sign out** immediately revokes that session.

The issuer authenticates the person using their passkey. The trusted administrator is responsible for pairing the correct person with the Npay membership during enrollment. Memberships in this checkout have existing synthetic subject labels. Enrollment does not verify real-world employment, onboard a new agent or establish production identity.

For invitations already prepared in the local inbox, run `npm.cmd run auth:inbox` in an interactive PowerShell terminal. It displays the outstanding enrollment links to the current Windows account. Administrators can prepare an invitation using `npm.cmd run auth:invite -- <principal-uuid> "Operator name" --inbox`. The inbox stores the invitation secret encrypted with Windows DPAPI. Redeemed, revoked and expired invitations disappear from the listing.

After copying a session token, this read-only PowerShell check displays the mapped principal and agent IDs.

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:4100/v1/me' -Headers @{Authorization = 'Bearer ' + (Get-Clipboard -Raw).Trim()}
```

Finance sessions expire after five minutes. Agent sessions expire after fifteen minutes. A new session requires another passkey verification. The local bearer works on `/v1/me` and the six sandbox transfer routes. Each command also checks the current database role and agent scope. Ordinary ledger operations require their existing authorization path. The separate password forms in the agent and administration applications are outside this local API sign-in flow.

## Start or recover the issuer

Run from the Npay root with the dedicated database running. Migrations 017 and 018 install the credential, enrollment, session and revocation commands. The initializer sets up one issuer authority and can be repeated under its original Windows account.

```powershell
npm.cmd run db:up
npm.cmd run db:migrate
npm.cmd run auth:init
npm.cmd run build:backend
npm.cmd run auth:operators
```

Start `npm.cmd run auth:serve` and `npm.cmd run dev:api` in separate terminals when these services are stopped. The issuer serves only the loopback interface and expects the exact `localhost:4110` origin and host. Open the page using `localhost`. `auth:invite` also accepts a principal UUID and a quoted individual name. `auth:revoke -- <principal-uuid>` invalidates the current invitation, credential and its sessions. A replacement requires a new invitation and a new passkey. Expired unused invitations can be replaced by running the invite command again.

The authenticator retains the private passkey. PostgreSQL stores its public key, counter, identity binding and session or invitation digests. The local issuer authority is separately sealed with Windows DPAPI under the current Windows account in the ignored `backend/private/local-issuer/authority.dpapi`. The API database password alone cannot authorize enrollment or session issuance. The issuer's Windows account and database owner are privileged trust boundaries. Preserve the matching authority and its Windows profile when backing up the local setup.

## Verify

`npm.cmd run auth:verify` exercises actual browser WebAuthn ceremonies with separate virtual authenticators for maker, checker and agent. The test uses a rolled-back transaction on `npay_local` and checks the absence of its test credentials and sessions afterward. It checks single-use enrollment, replay denial, origin, runtime grants, expiry, role scope, membership deactivation, credential revocation and sign-out. Run `npm.cmd run db:verify` for the migration registry, role grants and forced row security. Hardware user verification and enrollment of the actual operators require their participation. [Passkey verification library](https://simplewebauthn.dev/docs/packages/server)
