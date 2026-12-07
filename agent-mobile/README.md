# Npay mobile

With the Npay backend running, start the Android emulator and run these commands from `agent-mobile`.

```powershell
flutter pub get
flutter run
```

The Android emulator connects to `http://10.0.2.2:4100/v1`. A physical Android phone uses `http://127.0.0.1:4100/v1` through USB. Enable USB debugging, authorize this PC on the phone, and restore the forwarding rule after reconnecting the device or restarting ADB.

```powershell
adb -d reverse tcp:4100 tcp:4100
flutter run
```

Sign in as the admin and choose **Add agent** to complete the four-step form. The agent uses those credentials to open **Send money** or **Wallet top-up**. For Bangladesh, Pakistan and India, choose a Finxplor sandbox institution, enter a USD amount and select **Get estimate**. A destination with verified permission also supports **Get estimate and save draft**. **Saved drafts** reopens server-stored drafts and **Check submission requirements** lists outstanding requirements. The Philippines uses the session-local AED to GCash draft. Wallet top-up records a pending request.

**Practice a transfer** opens a separate on-device wallet for the signed-in session. Choose a delivery method, enter an amount, review the test recipient and sample price, and confirm to see a practice receipt. Returning to practice shows the most recent practice reference for that country. Signing out or restarting clears the practice wallet.

`lib/main.dart` provides the account repository and session BLoC. The features in `lib/features/` organize session events, onboarding and top-up Cubits, and their presentation widgets. `lib/core/api.dart` handles HTTP, and `lib/shared/` holds shared UI. Run `flutter analyze`, `flutter test` and `flutter build apk --debug` for local checks.
