Flutter commands for the connected Npay agent app

From `agent-mobile`:

```powershell
flutter run
```

Native Android and iOS builds use the configured Npay HTTPS API by default. Keep the already-running ngrok tunnel and backend available; do not start a second tunnel for the same URL. If Flutter does not select the phone automatically, find its ID with `flutter devices`, then run `flutter run -d <device-id>`.

While the app is running in the terminal:

- `r` applies Dart/UI changes with hot reload.
- `R` restarts the Flutter app.
- `q` stops the run.

Common setup and recovery commands:

```powershell
flutter devices
flutter pub get
flutter doctor -v
flutter analyze
flutter test
flutter clean
flutter pub get
flutter run
```

Use `flutter clean` if stale generated build files keep causing errors. It makes the next build slower. Dependency updates are not needed just because `flutter pub get` reports newer versions; those messages are informational.

Local backend over USB (optional): start the API on this PC, then run:

```powershell
adb -d reverse tcp:4100 tcp:4100
flutter run --dart-define=NPAY_API_URL=http://127.0.0.1:4100/v1
```

`adb reverse` is only for the local API option. For the already-running ngrok tunnel, just use `flutter run`.
