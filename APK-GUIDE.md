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

---
## Your site is on GitHub Pages (deicide-afk.github.io) – extra notes
- `firebase.json` (ignore list / headers) only applies to Firebase Hosting, so it has no effect on GitHub Pages. Keep the source zips out of the repo.
- GitHub Pages cannot set cache headers; the service worker already handles updates, so nothing is needed.

## The address bar / link at the top of the app (the "web shortcut" look)
Android only hides it when the website vouches for the app ("Digital Asset Links"). It shows when that check fails. Two things are needed:
1. **`.nojekyll`** in the repo root (included in this update). Without it GitHub Pages hides every folder that starts with a dot, including `.well-known`.
2. **`.well-known/assetlinks.json`** in the repo root, using the `assetlinks.json` file from the PWABuilder zip. On github.com: *Add file → Create new file*, type `.well-known/assetlinks.json` as the name, paste the file's text, commit.
   - It must be at the **root of the domain**: `https://deicide-afk.github.io/.well-known/assetlinks.json` must open and show the JSON. If your app lives at `deicide-afk.github.io/SOMETHING/`, the file has to go in the repository named exactly `deicide-afk.github.io` instead.
3. Check it: https://developers.google.com/digital-asset-links/tools/generator → enter the site and the package name, press *Test statement*.
4. **Uninstall the APK and install it again** (Android remembers the failed check), with Chrome up to date.

## Changing the splash screen / icon
The splash screen is baked into the APK when PWABuilder builds it. After deploying the new icons, run PWABuilder again with the **same package ID and the same signing key**, then install the new APK over the old one.

## Never share
`signing.keystore` and `signing-key-info.txt` (it holds the passwords). Only `assetlinks.json` is public.
