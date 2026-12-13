# Turning RR Dashboard into an Android app (APK) — free, no Play Store

## What is already prepared in this update
- `manifest.webmanifest` – app name, colours, "standalone" (full-screen) mode
- `icons/` – 192, 512 and maskable 512 icons (Jarvis) + the iPhone icon
- `sw.js` – lets the app open with no signal and shows an "Update" button when a new version is deployed
- Firebase Hosting serves everything over HTTPS (required for an installable app)

## Option 0 – works today, no APK at all
On an Android phone open your site in Chrome → menu (⋮) → **Install app** (or "Add to Home screen").
You get the icon, a full-screen window and the offline start. On iPhone: Safari → Share → **Add to Home Screen**.

## Option 1 – real APK file (recommended): PWABuilder (free website, no installs)
1. Deploy this update first. Open `https://YOUR-SITE.web.app` once in Chrome and check it can be installed.
2. Go to **pwabuilder.com**, paste your site address, press **Start**. Fix anything it flags in red (the icons and manifest are already done).
3. Press **Package for stores → Android**. Choose:
   - Package ID: something permanent, e.g. `app.rr7024.dashboard`  (cannot be changed later)
   - App name: RR Dashboard
   - **Signing key: "Create new"** → this is what lets you install without the Play Store
   - Format: **APK** (not AAB)
4. Download the zip. Inside: the signed **APK**, your **signing key file + passwords**, and an **assetlinks.json** text.
5. **Keep the signing key safe** (copy it to Google Drive + a flash drive). If it is lost you can never update the same app on phones — you would have to uninstall and reinstall.
6. Create the folder `.well-known` in your project and put the `assetlinks.json` from step 4 inside it, then deploy. This removes the browser address bar so it looks like a normal app. (`firebase.json` already serves that file correctly.)
7. Send the APK to the phones (Drive / Messenger / USB). On each phone: Settings → allow **Install unknown apps** for the app you opened it from → tap the APK → Install. Android may show a "unknown developer" warning; this is normal for apps outside the Play Store.

## Option 2 – command line: Bubblewrap (only if PWABuilder does not work)
Needs Node.js, Java JDK 17 and the Android SDK.
```
npm i -g @bubblewrap/cli
bubblewrap init --manifest https://YOUR-SITE.web.app/manifest.webmanifest
bubblewrap build        # makes app-release-signed.apk
bubblewrap fingerprint  # prints the SHA-256 for assetlinks.json
```

## After it is installed
- **Updating the app = deploying the website.** The APK just opens your site, so new features and fixes reach every phone without sending a new APK. You only need a new APK if you change the app name, package ID or icon.
- When a new version is deployed, phones show a small **"A new version is ready — Update"** bar. Tap it when the top says "Saved".
- Counts typed with no signal are kept on the phone and sent automatically when the signal returns.

## assetlinks.json (what step 6 contains — PWABuilder fills in the real values)
```
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "app.rr7024.dashboard",
    "sha256_cert_fingerprints": ["AA:BB:...:FF"]
  }
}]
```
