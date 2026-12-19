# Npay mobile

## Agent workspace

Sign in with an agent account created in the master dashboard. The dashboard administrator must open the agent's ledger wallet before the agent can start a funded workflow. The Flutter app bundles the dashboard’s variable Manrope font and uses its forest green, pale green and white surfaces.

| Agent screen | Connected workflow |
| --- | --- |
| Home | PostgreSQL available and reserved AED capacity, freshness, pending work, recorded transfers and sandbox drafts |
| Customers | Agent-scoped directory, real customer registration and consent, two identity document sides, KYC review status, decision reason and corrective revision |
| Customer details | Versioned synthetic bKash and GCash beneficiaries bound to the selected customer |
| Transfers | Finxplor indicative pricing and qualifying sandbox order workflow, separate practice routes, paged ledger history, status, timeline and recorded receipt |
| Wallet | Payment receipt upload, request history, rejection reasons, journal references and separate commission accruals |
| Profile & support | Account identity, authenticator setup, persisted English/Arabic preference, encrypted requests to the admin support inbox and sign-out |

For an onboarded agent, **Agents → Agent access & support** in the dashboard issues a private 30-minute, single-use activation or recovery reference after an administrator confirms identity and re-enters their password. The agent redeems it under **Activate account** or **Recover access** on the mobile sign-in screen. Enrolled agents use a six-digit authenticator code at sign-in and for recovery.

**Send for a registered customer** binds the selected bKash or GCash beneficiary and revision to the customer, amount, quote and evidence. The agent can save an eligible draft and reopen it from **Transfers**. Recorded receipts can be previewed and copied or shared with the Android system chooser. **Guided practice** contains the 88 example screens from the supplied design exports. Example identities, sample outcomes and practice funds stay on-device.

The mobile API uses the authenticated agent session to choose the account. The database maps it to its enrolled organization and ledger agent. The admin dashboard can review a mobile submission in **Customers** and **KYC review**. A compliance operator can open the submitted encrypted Emirates ID images. The database records access and retains each review decision. A request for corrections creates a new KYC case and an encrypted profile revision.

Customer onboarding uses real customer-provided identity fields, recorded consent, and images of both Emirates ID sides. Phone OTP is temporarily disabled in `backend/api/src/modules/agent-workspace.controller.ts` at `customerPhoneVerificationEnabled`; the app reads this setting from the authenticated onboarding configuration endpoint. The phone number is saved as unverified, never promoted based on agent entry. An admin can complete manual KYC review after opening the profile and both images and recording document, identity, and screening results. An approved customer with an unverified phone remains blocked from wallet quotes and transfers. To restore OTP after the Twilio sender is active, change `customerPhoneVerificationEnabled` to `true` in that API file and redeploy the backend; the existing app OTP step and challenge database are retained and appear automatically. The phone field accepts UAE local numbers and E.164 international numbers. Several existing transfer and top-up screens retain English field labels.

Sandbox estimates can be reviewed with outstanding provider qualifications. Execution requires the existing independently qualified terms, checker, reservation and evidence checks. Practice receipts and drafts are distinct from provider-confirmed receipts. An unknown provider outcome must be recovered under its original reference.

### Local verification

From the Npay repository root, build the backend with `npm.cmd run build:backend`. Install or verify the scoped functions with `node backend/scripts/local/connect-admin-workspace.mjs 764c1623-1cee-5934-e447-7c2a5e4163e3` on the dedicated local installation. Then run `node --env-file=backend/.env backend/tests/integration/agent-workspace.mjs`. Its temporary accounts, cases and beneficiary writes are rolled back together. The Finxplor trial regression is `npm.cmd run test:finxplor:trial`.

From `agent-mobile`, run `flutter test`, `flutter analyze` and `flutter build apk --debug`. To launch on a connected Android phone, use `flutter run`. The native API base is `https://caramel-unrented-thank.ngrok-free.dev/v1`.

For Google Play internal testing, run `flutter build appbundle --release` from this directory. Upload `build/app/outputs/bundle/release/app-release.aab`. Release signing reads `~/.npay/android-signing/upload.properties`, or the file specified by `NPAY_ANDROID_SIGNING_PROPERTIES`. Set `storeFile` (relative to the properties file or absolute), `storePassword`, and `keyAlias`. Set `keyPassword` if it differs from the store password. Keep an encrypted backup of the upload keystore and signing properties outside the repository for future releases.


## Chrome or Edge on Windows

Start the backend from the repository root with `npm.cmd run dev:api`. In another terminal, run from `agent-mobile`:

```powershell
flutter run -d chrome --web-port 4300
```

Use `-d edge` for Edge. Keep port 4300: the API allows browser requests from `http://localhost:4300` and `http://127.0.0.1:4300`. Restart the backend after updating this project so it picks up that setting. The browser connects to the API at `http://127.0.0.1:4100/v1` on this PC.

To use a standalone app window, choose **Install Npay** or **Install page as app** from Chrome's menu while the app is open. This uses the local web app; keep its server and backend running. It does not enable offline transfers.

`flutter build web --release` creates the web bundle in `build/web`. Serve it over HTTP on port 4300; opening `index.html` directly from disk is unsupported. The backend `.env` stays on the server and is not part of this bundle.

## Native Windows app

The Windows launcher is included. Install Visual Studio with the **Desktop development with C++** workload and its default components, then verify it with `flutter doctor`.

```powershell
flutter run -d windows
flutter build windows --release
```

The built application is `build/windows/x64/runner/Release/npay_agent.exe`. To share it, zip the entire `Release` folder, including its DLLs and `data` folder. The local backend must run on the receiving PC as well.

## Android

From the Npay project root, start the local API and its restricted mobile tunnel with one command. Keep it running while using the phone. The tunnel policy allows only the API health check and mobile API paths.

```powershell
npm.cmd run dev:mobile
```

Native Android and iOS builds use `https://caramel-unrented-thank.ngrok-free.dev/v1` by default. From `agent-mobile`, run:

```powershell
flutter pub get
flutter run
```

For testing independently of the development PC, build against the hosted staging API from the approved tester network:

```powershell
flutter build apk --debug --dart-define=NPAY_API_URL=https://npay.nukhbapay.com/v1
```

That APK uses staging accounts and data. The local tunnel build requires Docker, the API, the tunnel and the development PC to stay online.

For local development through USB, enable USB debugging, authorize the PC on the phone, and run:

```powershell
adb -d reverse tcp:4100 tcp:4100
flutter run --dart-define=NPAY_API_URL=http://127.0.0.1:4100/v1
```

For the Android emulator's local connection, use `flutter run --dart-define=NPAY_API_URL=http://10.0.2.2:4100/v1`.

Sign in as the admin and choose **Add agent** to complete the four-step form. The agent uses those credentials to open **Send money** or **Wallet top-up**. For UPI, SBI, Janata Bank, JazzCash and Easypaisa, select the customer and beneficiary, enter an AED amount and purpose, then tap **Get estimate**. A current published AED rate opens **Review & consent** with the receiving amount, AED 5.00 service fee and total. Record simulated consent and payment evidence, then confirm the simulation. Customer transaction history can reopen the quote, and the admin dashboard shows the recorded steps in **Sandbox transfer drafts** under **Transfers**. Wallet top-up records a pending request.

**Practice a transfer** opens a separate on-device wallet for the signed-in session. Choose a delivery method, enter an amount, review the test recipient and sample price, and confirm to see a practice receipt. Returning to practice shows the most recent practice reference for that country. Signing out or restarting clears the practice wallet.

### Recover an agent account

1. In the app, choose **Recover access**, enter the agent's registered email, and select **Request recovery**.
2. In **Master admin → Agents → Agent access & support**, choose **Review request**. For first-time activation, select the agent and choose **Activation**.
3. For activation, select a branch and enter the authorized AED transaction limit if the agent needs a wallet. Enter your administrator password. Checking the identity confirmation issues the activation reference and opens the AED wallet in one transaction. An existing active wallet keeps its balance and limit. For recovery, check identity, enter your password and choose **Issue private reference**. Use **Copy reference** and give it privately to the verified agent. The dashboard shows expiry in Dubai time. Replacing or revoking a reference invalidates the old code.
4. Within 30 minutes of issue, the agent opens **Recover access → I already have a recovery reference** (or **Activate account** for an activation). Paste the reference, set the new password, and provide the agent's authenticator code if enrolled. Choose **Back to sign in** and sign in with the new password. Redemption ends previous mobile sessions.

`lib/main.dart` provides the account repository and session BLoC. The features in `lib/features/` organize session events, onboarding and top-up Cubits, and their presentation widgets. `lib/core/api.dart` handles HTTP, and `lib/shared/` holds shared UI. Run `flutter analyze`, `flutter test` and `flutter build apk --debug` for local checks.
