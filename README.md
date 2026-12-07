# Medfolk

An offline-first Android app for keeping track of a family's medicines.

One person can look after everyone: a profile per person, dose reminders, a record of what was
taken, stock and prices, prescriptions and doctor visits. Phones in the family can sync chosen
profiles with each other: directly over the same Wi-Fi, or, if you want, through a small relay
server that you host yourself. No account, no analytics, no ads.

Medfolk reminds and records. It never suggests doses or gives medical advice.

## Features

- Today view with dose reminders (taken, skipped, missed, snooze)
- Medicines with schedules, stock, prices and photos
- Prescriptions (photos and PDFs), doctors, clinics and revisit reminders
- Calendar, monthly spending, doctor report PDF
- Per-profile sync between paired phones (Wi-Fi, or an optional relay server)
- Backup and restore, app lock, home-screen widget

## Repository layout

```
mobile/    the Android app (Expo, React Native, TypeScript)
server/    the optional relay server for sync over the internet
```

## Build the app

Needs Node, the Android SDK and a USB-connected phone with USB debugging on. Everything runs in
`mobile/`.

```bash
cd mobile
npm ci
npm run android        # development build on the phone
npm run check          # typecheck, lint, tests
```

Release APK (signed with `mobile/keystore/` if present, otherwise the debug key):

```bash
cd mobile
npx expo prebuild --platform android
cd android
./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The APK is `mobile/android/app/build/outputs/apk/release/app-release.apk`.

## Updating an installed copy

1. Put the `keystore/` folder (release key and password) in `mobile/`.
2. In `mobile/app.json`, raise `version` and `android.versionCode` (the code must go up every
   time).
3. Build the release APK as above.
4. Install the APK on the phone. It updates in place and keeps the data, as long as it was signed
   with the same key.

## Sync over the internet (optional)

By default, phones sync only when they are on the same Wi-Fi. If you want family phones to sync
from anywhere, you can run your own relay server and enter its address in the app (Settings →
Sync). It works like a mailbox: a phone leaves an encrypted package for a paired phone, which
picks it up later. The two phones don't need to be online at the same time.

Everything is encrypted on the phone with a key that only the paired phones have. The server
sees encrypted data, sizes, times and IP addresses; never names, medicines or prices. There is no
public server and no address built into the app: each family hosts its own.

How to host one (free on Cloudflare, or on any small server with Node): see
[server/README.md](server/README.md).

## License

MIT, see [LICENSE](LICENSE).
