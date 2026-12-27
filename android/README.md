# INChat for Android

A small app that opens https://barth-in-chat-app.vercel.app full screen through Chrome (Trusted Web Activity). Changes to the web app reach it by themselves; a new APK is needed only when something in this folder changes.

- `StartActivity` opens INChat, also when Chrome does not answer (phones that limit auto start). The first time, `SetupActivity` asks for notifications, no battery limit and auto start.
- `NoticeService` shows the notifications that Chrome receives, in the channels of `Channels` (messages, messages without sound, calls).
- `ContactsActivity` reads the numbers and email addresses of the phone's contacts when INChat asks (`inchat://contacts`) and gives them to INChat's page.
- `OnceActivity` shows a view-once photo (`inchat://once`) on a screen that the phone keeps out of screenshots and recordings. INChat's page gives it a pass for one minute and, in an encrypted chat, the photo's key (`src/utils/once.ts`).

New version: raise `versionCode` and `versionName` in `app/build.gradle` and `version` in `public/get/index.html`, then

    gradle -p android assembleRelease lintRelease
    apksigner sign --ks inchat.jks --out public/inchat.apk android/app/build/outputs/apk/release/app-release-unsigned.apk

The key is not in this repository. A phone updates the app only when it was signed with the same key, and `public/.well-known/assetlinks.json` names its fingerprint.
