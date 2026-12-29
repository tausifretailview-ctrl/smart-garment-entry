# EzzyERP — Android native app (Capacitor)

Android only. The app wraps the same Vite/React build used on the web and PWA.

## Prerequisites (Windows)

1. **Node.js 18+** — `node -v`
2. **Java JDK 21** — `java -version` (required for Capacitor 7 / Gradle; JDK 17 alone is not enough)
3. **Android Studio** — https://developer.android.com/studio  
   - SDK Platform 36 (Android 16) — the app is built against and targets API 36, which Google Play requires  
   - Android SDK Build-Tools  
   - Android SDK Platform-Tools  
4. **Environment** (PowerShell, adjust if SDK path differs):

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path += ";$env:ANDROID_HOME\platform-tools"
```

5. **`.env`** in project root with production values (used at build time):

```
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-key
```

## One-time setup

```bash
cd smart-garment-entry
npm install
npm run build
npx cap add android
```

If `android/` already exists from the repo, skip `cap add android` and only run `npm run build:android`.

### Launcher icons

PWA icons (`public/icon-192.png`, etc.) may be missing in some clones. After `cap add android`, use Android Studio **File → New → Image Asset** to set the app launcher icon on `android/app/src/main/res/mipmap-*`.

## Daily workflow

```bash
# 1. Build web assets and copy into android/
npm run build:android

# 2. Open in Android Studio
npm run android:open
```

In Android Studio: wait for Gradle sync → choose emulator or USB device → **Run**.

Or from CLI (device/emulator must be ready):

```bash
npm run android:run
```

## Sideload debug APK (share with users)

One command (build web + sync + assemble debug APK):

```bash
npm run build:apk:debug
```

**Output file:**

```
android/app/build/outputs/apk/owner/debug/app-owner-debug.apk
```

Copy `app-owner-debug.apk` to phones. Users must allow **Install unknown apps** for the file manager or browser used to open the APK.

Release APK (unsigned, for testing only):

```bash
npm run build:apk:release
```

Output: `android/app/build/outputs/apk/owner/release/app-owner-release-unsigned.apk` (sign before distribution).

## Field Sales app (salesmen)

A second app built from the same project (Gradle flavor `fieldsales`): app id `com.ezzyerp.app.fieldsales`, name **Field Sales**, orange icon and splash. It installs **next to** the EzzyERP owner app and opens the salesman app instead of the owner dashboard.

```bash
npm run build:apk:field-sales
```

Output: `android/app/build/outputs/apk/fieldsales/debug/app-fieldsales-debug.apk`

- Any shop (default): the salesman picks the shop, signs in with the salesman login from Employee Master (Field Sales access on), and lands in the salesman app. Next launches open the salesman app directly.
- One shop: `CAPACITOR_ORG_SLUG=ella-noor npm run build:apk:field-sales` (PowerShell: `$env:CAPACITOR_ORG_SLUG="ella-noor"; npm run build:apk:field-sales`) opens that shop's Field Sales login.

`npm run build:android` writes the Field Sales start page to `android/app/src/fieldsales/assets/capacitor.config.json` (`scripts/android-field-sales-config.mjs`) after `cap sync`. Both apps load the live site, so web changes reach them without a new APK.

Android Studio: pick the build variant (`ownerDebug` / `fieldsalesDebug`) in **Build → Select Build Variant**.

## Dispatch app (packing / dispatch staff)

A third app from the same project (Gradle flavor `dispatch`): app id `com.ezzyerp.app.dispatch`, name **Dispatch**, green icon and splash. It installs next to EzzyERP and Field Sales and opens the Dispatch app (`/{shop}/dispatch-app`) for a login with Dispatch App Access in Employee Master.

```bash
npm run build:apk:dispatch            # debug APK to test
npm run build:apk:dispatch:release    # signed when android/keystore.properties exists
npm run build:aab:dispatch            # Play Store bundle
```

Output: `android/app/build/outputs/apk/dispatch/debug/app-dispatch-debug.apk` (bundle: `android/app/build/outputs/bundle/dispatchRelease/app-dispatch-release.aab`).

- Any shop (default): the staff pick the shop, sign in with the mobile number login, and land in the Dispatch app. One shop: `CAPACITOR_ORG_SLUG=<shop> npm run build:apk:dispatch`.
- Start page: `android/app/src/dispatch/assets/capacitor.config.json`, written by `scripts/android-field-sales-config.mjs` with the Field Sales one.
- Permissions: internet, camera (packing photo) and notifications (new order alert). No location (`android/app/src/dispatch/AndroidManifest.xml` removes it, like the owner app).
- It loads the live site, so the Dispatch pages must be deployed (and SQL 201 run) before the app shows them.

## Leads app (sales staff)

A fourth app from the same project (Gradle flavor `leads`): app id `com.ezzyerp.app.leads`, name **Leads**, violet icon and dark splash. It opens the Leads app (`/{shop}/leads-app`) for a login with Leads App Access in Employee Master.

```bash
npm run build:apk:leads            # debug APK to test
npm run build:apk:leads:release    # signed when android/keystore.properties exists
npm run build:aab:leads            # Play Store bundle
```

Output: `android/app/build/outputs/apk/leads/debug/app-leads-debug.apk`.

- Any shop (default), or one shop: `CAPACITOR_ORG_SLUG=<shop> npm run build:apk:leads`. Start page: `android/app/src/leads/assets/capacitor.config.json`, written by `scripts/android-field-sales-config.mjs`.
- Permissions: internet, camera (barcode on a quotation), notifications, and `SCHEDULE_EXACT_ALARM` (follow-ups ring at the exact time). Android 14+ keeps "Alarms & reminders" off for a new app: the app shows a button that opens that setting, and without it the phone may ring some minutes late.
- "From contacts" is `LeadsContactsPlugin.java` (the phone's own picker, no contacts permission), registered only in this app (`MainActivity`).
- It loads the live site, so the Leads pages must be deployed (and SQL 233 run) before the app shows them.

## Ezzy Messages (the WhatsApp phone app)

A fifth app from the same project (Gradle flavor `whatsapp`): app id `com.ezzyerp.app.whatsapp`, name **Ezzy Messages**, green icon and splash. It opens the WhatsApp phone app (`/{shop}/whatsapp-app`): message logs, analysis, linking the shop's number with a code, and bulk messages where the shop has them on. The name and icon must stay our own: "WhatsApp" and its logo are Meta's, and Google Play removes apps that use them.

```bash
npm run build:apk:whatsapp            # debug APK to test
npm run build:apk:whatsapp:release    # signed when android/keystore.properties exists
npm run build:aab:whatsapp            # Play Store bundle
```

Output: `android/app/build/outputs/apk/whatsapp/debug/app-whatsapp-debug.apk`.

- Any shop (default), or one shop: `CAPACITOR_ORG_SLUG=<shop> npm run build:apk:whatsapp`. Start page: `android/app/src/whatsapp/assets/capacitor.config.json`, written by `scripts/android-field-sales-config.mjs`.
- Permissions: internet and notifications. No camera and no location (`android/app/src/whatsapp/AndroidManifest.xml` removes them).
- It loads the live site, so its pages must be deployed before the app shows them. It needs no SQL of its own.

## Live reload during development (optional)

Terminal 1:

```bash
npm run dev
```

Note your PC LAN IP (e.g. `192.168.1.5`). Temporarily edit `capacitor.config.ts`:

```ts
server: {
  url: "http://192.168.1.5:8080",
  cleartext: true,
},
```

Then:

```bash
npx cap sync android
npm run android:open
```

Remove `server.url` before **local live-reload** dev only. Keep `server.url` for production remote-shell APKs.

## Native features (Capacitor)

| Feature | Package |
|---------|---------|
| Splash screen | `@capacitor/splash-screen` |
| Status bar (ERP blue `#1e40af`) | `@capacitor/status-bar` |
| Keyboard resize | `@capacitor/keyboard` |
| Hardware back | `@capacitor/app` |
| Offline detection | `@capacitor/network` |
| Save / send PDFs (Documents/EzzyERP, share sheet) — app 1.4.0+ | `@capacitor/filesystem`, `@capacitor/share` (`src/lib/nativeFiles.ts`) |
| Field Sales task reminders at their time — app 1.4.0+ | `@capacitor/local-notifications` (`src/lib/fieldTaskReminders.ts`) |
| Field Sales one-phone login keeps the same phone after a reinstall — app 1.6.0+ | `@capacitor/device` (Android id, `src/lib/fieldSalesDevice.ts`, SQL 158) |

**Native plugins need a new APK.** Web changes reach installed apps without a reinstall, but a new plugin only works in an APK built after it was added (`npx cap sync android` then build). Apps older than 1.4.0 show "Update the EzzyERP app to save or send PDFs" instead of doing nothing, and ring task reminders only while the app is open.

`PwaInstallBanner` is hidden in the native WebView. Offline UI uses `OfflineIndicator` + network plugin on native.

## Release APK / AAB (Play Store or direct install)

The Android shell loads **https://app.inventoryshop.in** at runtime (same as desktop Electron). Web updates deploy via Vercel — no APK reinstall for code changes. Bump `versionCode` / `versionName` in `android/app/build.gradle` only when releasing a new native build.

### Signing (one-time)

1. Generate keystore **outside the repo** (save passwords securely):

```powershell
mkdir $env:USERPROFILE\keys -ErrorAction SilentlyContinue
cd $env:USERPROFILE\keys
keytool -genkey -v -keystore ezzyerp-release.keystore -alias ezzyerp -keyalg RSA -keysize 2048 -validity 10000
```

2. Copy `android/keystore.properties.example` → `android/keystore.properties` and set absolute `storeFile` path + passwords (file is gitignored).

### Build signed APK (direct install)

```powershell
npm run build:apk:release
npm run build:apk:field-sales:release
```

**Output:** `android/app/build/outputs/apk/owner/release/app-owner-release.apk` and `android/app/build/outputs/apk/fieldsales/release/app-fieldsales-release.apk` (signed when `android/keystore.properties` exists, otherwise `…-release-unsigned.apk`).

Rename to `EzzyERP-<versionName>.apk` and upload it to the private Supabase storage bucket `app-downloads`. Then set `CURRENT_APK_VERSION` in `supabase/functions/download-apk/index.ts` and `ANDROID_APK_VERSION` in `src/config/downloads.ts` to the same version, and redeploy `download-apk`. Install pages (e.g. `https://app.inventoryshop.in/ella-noor/install`) download through that function.

Do **not** keep APK/EXE files in `public/downloads/`: the web build copies `public/` into `dist/`, and `cap sync` copies `dist/` into the next APK. `build.gradle` now skips installer files when packaging, but delete any old ones there anyway.

### Build for Google Play (AAB)

Google Play takes an **AAB** (app bundle), not an APK, and each app is its own Play listing:

```powershell
npm run build:aab:owner
npm run build:aab:field-sales
```

**Output:**

- EzzyERP (`com.ezzyerp.app`): `android/app/build/outputs/bundle/ownerRelease/app-owner-release.aab`
- Field Sales (`com.ezzyerp.app.fieldsales`): `android/app/build/outputs/bundle/fieldsalesRelease/app-fieldsales-release.aab`

Before building for Play:

1. `android/keystore.properties` must exist (see Signing). The key you sign with becomes the **upload key**; keep the keystore file and passwords safe — without them you cannot upload an update.
2. `android/app/google-services.json` (Firebase, gitignored) must hold **both** package names, or push alerts do not work in the build.
3. Raise `versionCode` in `android/app/build.gradle` for every upload (Play refuses a code it has seen). `versionName` is what users see.
4. Do not set `CAPACITOR_ORG_SLUG`: the Play build is for every shop (the user types the shop code on first open).

Play Console needs these public pages (served by the web app, no login):

- Privacy policy: `https://app.inventoryshop.in/privacy-policy`
- Account / data deletion: `https://app.inventoryshop.in/delete-account`
- Terms: `https://app.inventoryshop.in/terms`

Their text is in `src/lib/legalDocs.ts`. When the app starts collecting something new, change the text in the same PR.

## App ID

Default: `com.ezzyerp.app` in `capacitor.config.ts`. Change before first Play Store upload if needed, then:

```bash
npx cap sync android
```

## Permissions

The two apps ask for different permissions (checked in the merged manifests):

| Permission | EzzyERP (owner) | Field Sales | Why |
|---|---|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | yes | yes | The app loads the live site |
| `CAMERA` | yes | yes | Barcode scan, product photos |
| `POST_NOTIFICATIONS`, `WAKE_LOCK` | yes | yes | Alerts and reminders |
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | **no** | yes | Salesman route during work hours |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` | **no** | yes | Location while the app is closed (Play asks for a declaration and a short video) |
| `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM` | **no** | yes | Task reminders at their time, kept after a restart |

- Shared permissions are in `android/app/src/main/AndroidManifest.xml`. `android/app/src/owner/AndroidManifest.xml` takes the location / foreground-service / boot permissions out of the owner app (the plugins add them to every flavor); `android/app/src/fieldsales/AndroidManifest.xml` adds the exact-alarm permission.
- The owner app has no location permission, so a salesman must share location from the **Field Sales** app.
- `android:allowBackup="false"` and `data_extraction_rules.xml` (Android 12+ phone-to-phone transfer): the login and the Field Sales phone id live in the WebView's storage and must not be copied to another phone. App 1.7.0+.
- The location plugin's service is not exported (`tools:replace`, main manifest), and the owner app removes it and the GPS feature, so Play does not see a location foreground service in the owner app. GPS is optional in the Field Sales app (devices without GPS can install it).
- `allowNavigation` in `capacitor.config.ts` lists the shop site and this project's Supabase host only (not `*.supabase.co`): a page the app opens gets the phone bridge (camera, files, location).
- Check a build: `aapt dump permissions <apk>`.

## Files saved from the app

A WebView ignores a web page's "download" (a link with `download`, `window.saveAs`). `src/lib/nativeDownloads.ts` hands every such file (PDF, Excel, CSV, backup) to the Filesystem plugin instead (Documents/EzzyERP, with an "Open / Send" toast). It is the first import in `src/erpBootstrap.tsx` and must stay first: the PDF library reads `window.saveAs` once, when it loads. New code that needs a file saved or shared should call `src/utils/mobileDocumentDelivery.ts` directly.

## Printing from the app

A WebView has no print window: `print()` does nothing there. `src/lib/nativePrint.ts` (second import in `src/erpBootstrap.tsx`) turns every print into a PDF and opens Android's share sheet (printer app, WhatsApp, Files):

- react-to-print (bills, receipts, vouchers) — through `makeThermalAwarePrint` in `src/hooks/useGuardedReactToPrint.ts`;
- `window.print()` on a report page — a copy of the page, without the app's bars, is printed;
- a pop-up window that is written into and printed (`window.open("")` … `print()`).

The print view is laid out as on paper: `@media print` rules apply, `@media screen` rules do not, and the paper comes from the `@page` rule (80 mm / 58 mm roll, A5, A4, A4 landscape; no size = A4, or an 80 mm roll for a thermal receipt). The PDF is a picture of that view, so very long reports are heavy on a phone; a report that matters on the phone should make a real PDF and call `deliverPdfBlob`.

## Troubleshooting

| Issue | Fix |
|--------|-----|
| White screen on launch | APK uses remote shell (`server.url` → `https://app.inventoryshop.in`). Native splash must stay until the remote page loads (`launchAutoHide: false` in `capacitor.config.ts`). Rebuild APK with `npm run build:android` after changing Capacitor config — a Vercel web deploy alone does **not** update splash settings. Also check phone internet + Logcat. |
| Gradle sync failed | Open SDK Manager; install API 36 + Build-Tools; confirm JDK 21 |
| `gradlew` not found | Run `npx cap add android` once to generate `android/` |
| Supabase auth errors | Rebuild with correct `.env`; no localhost URLs in production |
| `ANDROID_HOME` not set | Set env var to your SDK path (see above) |
| PWA install banner on APK | Should not appear; rebuild if `Capacitor.isNativePlatform()` is false in WebView |

## iOS

Not configured. This project targets **Android only**.
