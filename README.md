# Medfolk

An offline Android app for keeping track of a family's medicines.

One person can look after everyone: a profile per person, dose reminders, a record of what was
taken, stock and prices, prescriptions and doctor visits. Phones in the family can sync chosen
profiles with each other over the same Wi-Fi. No server, no account, no internet.

Medfolk reminds and records. It never suggests doses or gives medical advice.

## Features

- Today view with dose reminders (taken, skipped, missed, snooze)
- Medicines with schedules, stock, prices and photos
- Prescriptions (photos and PDFs), doctors, clinics and revisit reminders
- Calendar, monthly spending, doctor report PDF
- Per-profile sync between phones on the same Wi-Fi
- Backup and restore, app lock, home-screen widget

## Build

Needs Node, the Android SDK and a USB-connected phone with USB debugging on.

```bash
npm install
npm run android        # development build on the phone
npm run check          # typecheck, lint, tests
```

Release APK (signed with `keystore/` if present, otherwise the debug key):

```bash
cd android
./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

## Updating an installed copy

1. Put the `keystore/` folder (release key and password) in the project root.
2. In `app.json`, raise `version` and `android.versionCode` (the code must go up every time).
3. Build:

   ```bash
   npm install
   npx expo prebuild --platform android
   cd android
   ./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
   ```

4. Install `android/app/build/outputs/apk/release/app-release.apk` on the phone. It updates in place
   and keeps the data, as long as it was signed with the same key.

## License

MIT, see [LICENSE](LICENSE).
