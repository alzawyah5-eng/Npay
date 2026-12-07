# Npay — Development Requirements

## 1. General development tools

- Git
- Node.js — compatible with project configuration
- npm
- pnpm — project-compatible version
- Docker Desktop
- Docker Compose

## 2. Database requirements

- PostgreSQL 17
- PostgreSQL client tools
- pgAdmin 4

Existing dedicated database configuration:

- Container: `npay-postgres`
- Host: `127.0.0.1`
- Port: `5433`
- Database: `npay_local`
- Administrator: `npay_admin`
- Volume: `npay-postgres-data`

Reuse the existing database. Do not recreate or reset it.

## 3. Backend requirements

- NestJS
- TypeScript
- PostgreSQL driver
- Database migration tools
- Authentication and security dependencies
- Validation libraries
- Background worker dependencies
- API documentation dependencies
- Testing dependencies

Install all dependencies declared in the existing backend package files using the repository lockfile.

## 4. Master dashboard requirements

- Next.js
- React
- TypeScript
- Existing UI component libraries
- Existing styling libraries
- API client dependencies
- Chart and reporting libraries
- Playwright and required browser binaries

Install dependencies from the existing package files.

## 5. Flutter agent application requirements

- Flutter SDK — compatible stable version
- Dart SDK — bundled with Flutter
- Android Studio
- Android SDK
- Android SDK Command-line Tools
- Android SDK Platform-Tools
- Android SDK Build-Tools
- Compatible Java JDK
- Gradle — project wrapper version
- Android NDK and CMake if required
- Android Emulator if needed
- ADB

Install all Flutter dependencies declared in `pubspec.yaml`, including existing packages for:

- State management
- Navigation
- API communication
- Secure storage
- Authentication
- Camera access
- Emirates ID image capture
- OCR
- Localization
- Receipt generation
- Application testing

Do not introduce unnecessary or duplicate packages.

## 6. Environment configuration

- Configure Flutter and Dart PATH.
- Configure Android SDK paths.
- Configure compatible Java and Gradle settings.
- Complete Android SDK license review.
- Configure Windows Developer Mode if required.
- Preserve existing project environment variables.
- Keep credentials in private, ignored configuration files.
- Do not modify other projects.

## 7. Installation verification

Run:

```powershell
git --version
node --version
npm --version
pnpm --version
docker --version
flutter --version
dart --version
java -version
adb --version
flutter doctor -v
flutter devices
```

From the Flutter application directory, run:

```powershell
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
```

From the Npay repository root in PowerShell, verify dependencies, both builds, backend tests, public contracts and the existing database.

```powershell
npm.cmd ls --all
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
node backend/scripts/validation/contracts.mjs --check
npm.cmd run db:verify
```

## 8. Installation rules

- Inspect existing installations before installing anything.
- Install only missing or incompatible requirements.
- Respect existing project versions and lockfiles.
- Use official installation sources.
- Do not expose credentials.
- Do not modify unrelated projects.
- Do not reset the PostgreSQL database.
- Do not push or deploy.
- Keep PhotonPay integrations in mock mode.
- Keep live money transfers disabled.
- Report any steps requiring manual user interaction.

## 9. Completion report

Provide:

- Installed requirements and versions
- Already available requirements
- Installation paths
- Environment configuration changes
- Verification results
- Remaining blockers
- Android APK build result

Do not claim application functionality is complete merely because the development environment is ready.

## 10. Installation record · 30 November 2026

| Requirement | Windows installation and verification |
|---|---|
| Git, Node.js, npm, pnpm | Existing Git 2.56.1.windows.1 in `C:\Program Files\Git\cmd`. Existing Node 24.22.2, npm 11.19.1 and pnpm 12.18.0 in `%LOCALAPPDATA%\Programs\node-v24.22.2-win-x64`. All four version commands passed. npm owns the repository lockfile. |
| Docker | Existing per-user Docker Desktop 4.100.0.246961 under `%LOCALAPPDATA%\Programs\DockerDesktop`, with client and engine 29.9.3 and Compose v5.7.1. |
| PostgreSQL and clients | Existing PostgreSQL 17.12 in `npay-postgres`. The container's psql, pg_dump and pg_restore each reported 17.12. The five explicit Npay logins passed `npm.cmd run db:verify`, with zero pending migrations. |
| pgAdmin 4 | Existing 9.19 desktop runtime in `C:\Program Files\PostgreSQL\18\pgAdmin 4\runtime`. The dedicated Npay database runs in Docker. |
| Backend workspaces | Existing NestJS 12.6.3 (common, core, platform-express), TypeScript 5.9.3, pg 8.16.3, reflect-metadata 0.2.2 and RxJS 7.8.2 in root `node_modules`. Authentication, security, validation, migration, worker and contract-generation code use project modules and Node built-ins. The backend build, typecheck, 32 unit tests and public-contract artifact check passed. |
| Dashboard and Playwright | Existing Next.js 16.4.6, React/React DOM 19.3.1, TypeScript 5.9.3 and Playwright 1.65.1. The production dashboard build passed. Chromium 159.0.8154.6, revision 1255, launched headless from the existing `%LOCALAPPDATA%\ms-playwright` cache. The dashboard declares no additional UI kit, CSS framework, charting or reporting package. |
| npm installation integrity | All 154 installed manifests matched `package-lock.json`. The 33 absent entries were optional. `npm.cmd ls --all` reported no dependency problems. |
| Private runtime configuration | The local configuration check passed for mock PhotonPay/identity, disabled live payouts, disabled real data and disabled agent cash collection. |
| Android Studio and Java | Installed Android Studio Rabbit 2, 2026.2.2 Patch 3 (2026.2.2.11, build 262.10968.63.2622.17032966) in `%LOCALAPPDATA%\NpayDev\android-studio`. Its bundled JBR provides java and javac 25.0.4.1. |
| Android SDK and ADB | Installed command-line tools 23.0 in `%LOCALAPPDATA%\NpayDev\android-sdk\cmdline-tools\latest`. Platform-tools 37.0.3 supplies ADB 1.0.41. `adb --version` passed. The user reviewed and authorized the Android SDK license. The SDK recorded `android-sdk-license` in its own licenses directory. |
| Environment | Set user `ANDROID_HOME` to `%LOCALAPPDATA%\NpayDev\android-sdk` and `JAVA_HOME` to the Android Studio `jbr` directory. Appended Flutter's `bin`, the JDK's `bin`, SDK `platform-tools` and `cmdline-tools\latest\bin` to user PATH. Flutter, Dart, Java and ADB resolved from the saved PATH. Restart VS Code to load it in its terminals. The Android build ran without a change to Windows Developer Mode. |
| Flutter and Dart | Installed the SHA-256-verified stable Flutter 3.50.0 SDK at `%LOCALAPPDATA%\NpayDev\flutter`, matching `agent-mobile/.fvmrc`. Framework revision `ab2912035e`, bundled Dart 3.14.0, DevTools 2.61.0. Both version commands passed. |
| Android compile and build components | Installed SDK Platform 36 revision 2, Build-Tools 36.0.0 and NDK 28.2.13676358. The Android build completed without a separate CMake installation. |
| Gradle and project configuration | Generated the Android runner from the pinned Flutter SDK template. The wrapper uses Gradle 9.5.0. The project pins Android Gradle Plugin 9.3.1 and Kotlin Gradle Plugin 2.4.20. Project-local Gradle settings allow two workers and a 2 GiB maximum JVM heap on this PC. |
| Flutter packages | `flutter pub get` resolved 36 packages in `agent-mobile/pubspec.lock`. Direct dependencies are Flutter, material_ui 1.1.0, http 1.6.0 and crypto 3.0.7. Test dependencies are flutter_test from the SDK and flutter_lints 6.0.0. Three imports now use the Material package specified in Flutter 3.50's template. Project code handles state, navigation and API authentication. The manifest declares no separate secure-storage, camera, ID capture, OCR or receipt plugin. flutter_localizations and intl are transitive dependencies. |
| Flutter diagnostics and devices | `flutter doctor -v` passed Flutter, Windows, Android toolchain, accepted Android licenses, Chrome, device discovery and network checks. It flags missing Visual Studio for optional Windows desktop development. `flutter devices` listed Windows, Chrome and Edge. No Android device or AVD was attached. An emulator is optional for these host-side tests and the debug APK build. |
| Flutter tests and analysis | Plain `flutter analyze` passed with zero issues. All three existing Flutter tests passed, including the agent sign-in widget test. The only change to existing Dart code was the Material import in `lib/main.dart`, `lib/features/workspace.dart` and `lib/features/send_money.dart`. |
| Android debug APK | `flutter build apk --debug` passed. Android Build-Tools `apksigner verify` validated the signature. `aapt2 dump badging` confirmed package `com.example.npay_agent`, version `0.1.0` (code 1), minimum SDK 24, compile/target SDK 36 and ABIs `arm64-v8a`, `armeabi-v7a`, `x86_64`. |

The 30 November debug APK was 173,428,912 bytes. Its SHA-256 is `fdf08fdeb9077b87945a46336cd5df49395192c0326bf109f91e5367a00ad134`. This digest identifies this build. Local debug signing and subsequent builds can produce a different digest.

The backend, dashboard and Android development environment is ready. All required installation and build checks completed. On-device execution was outside this verification run. The existing `npay_local` database was reused at `127.0.0.1:5433`, and provider access stayed in mock mode. No push or deployment was performed.

The Flutter and Android Studio Windows archives matched their published SHA-256 digests. Android SDK packages came from Google's SDK repository. [Flutter release catalog](https://storage.googleapis.com/flutter_infra_release/releases/releases_windows.json) · [Android Studio downloads](https://developer.android.com/studio) · [Android SDK package manager](https://developer.android.com/tools/sdkmanager)

## Local account application verification on 1 December 2026

The three project directories are `agent-mobile/`, `backend/` and `master-admin/`. Each Node project owns its package manifest, dependency lock and installation. The Flutter app uses flutter_bloc 9.1.2 and file_selector 1.1.0.

PostgreSQL 17.12 runs the account service in `npay_local` on port 5433. The account migration verifier reported zero pending migrations. The account integration checks used a transaction on the retained database and rolled back the test enrollment, uploads, sessions and top-up. Both client roles and the encrypted document round-trip passed.

Backend and web type checks, 56 backend unit tests, three browser tests, four Flutter tests and Flutter analysis passed. The admin web production build and Android debug build succeeded. The Android build tools verified the new APK signature. Device launch is left to the operator.

The current [Android debug APK](agent-mobile/build/app/outputs/flutter-apk/app-debug.apk) is 182,974,498 bytes. Its SHA-256 is `0fe890d1943907124815123888105f97440dad6e337e1bcc63024773911678dc`.
