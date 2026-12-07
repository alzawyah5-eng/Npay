# Local runbook

For the current Windows database setup, API, worker, tests and recovery, follow [the dedicated database handoff](database-handoff.md).

## Run the Android app locally

Install Flutter **3.50.0**, pinned in `.fvmrc`, and Android build tools. The SDK is listed in the [official Flutter release notes](https://docs.flutter.dev/release/release-notes). iOS builds require macOS.

```powershell
cd agent-mobile
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
flutter run
```

For a physical phone, authorize USB debugging on the device and run `adb -d reverse tcp:4100 tcp:4100` before `flutter run`. The app uses `http://127.0.0.1:4100/v1` on the phone and `http://10.0.2.2:4100/v1` on the Android emulator. The backend listens on Windows loopback. See [mobile setup](../../agent-mobile/README.md).

## Historical aggregate-schema walkthrough

1. Master records agent physical evidence, branch, `@npay.test` email and `+999` phone. Compliance independently approves. Master issues the expiring invitation.
2. Mock delivery supplies separate contact codes, activation token and TOTP enrollment URI. Agent chooses password and enrolls MFA. No shared password is supplied. Synthetic delivery is not real contact verification.
3. Finance maker records unique `SYNTH-` backing; checker verifies. Maker requests allocation, checker approves, maker/checker posts once. Top-up requests alone never credit. Recovery can take only available capacity and uses the same controls.
4. Agent registers a synthetic customer with consent, verifies mock phone, enters manual ID fields, supplies both fixtures and submits KYC. Compliance uses audited evidence/document access, reviews the current revision and discrepancies, then decides. Customers never get credentials.
5. Maker proposes each corridor's rational rate, fee, limit and commission policy; checker approves. Agent gets an immutable quote and exact customer consent. Finance separately verifies unique `SYNTH-COLLECTION-` payment evidence. Agent submits that payment ID before expiry.
6. Worker consumes the reservation outbox with a stable reference. Confirmed mock payout consumes reserve and enables receipt. Verified no-debit failure releases once. Unknown stays reserved: never retry as a new payout. Returns/refunds require evidence and maker/checker compensation. Commission settlement is separately approved.
7. Checker/auditor reconciles. Differences freeze new operations. There is no force-success/unknown-release/unfreeze button; investigate and approve resolution.

The historical HTTP and browser test results apply to the previous aggregate-schema application. Current database evidence and restore commands are in the [dedicated database handoff](database-handoff.md).

## Real-operation blockers

No legal, treasury, identity, AML, collection or PhotonPay approval is established. Public material in docs/08 is not account-specific evidence. The implementation invents no vendor endpoint/signature and has no live mode. Obtain every signed gate in docs/06 and independent verification before adding a real adapter or release configuration.
