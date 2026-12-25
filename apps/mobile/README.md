# CircleUp for Android and iOS

React Native with Expo. It needs a development build, because Expo Go has no WebRTC. Only Android is built and tried so far.

## Run it on an Android phone over USB

You need Android Studio's SDK, Java 17, a phone with USB debugging, and the development stack with `infra/compose/phone-gateway.yaml`,
`storage-browser.yaml`, `livekit.yaml` and `livekit-local.yaml`.
On Windows also CMake 3.31.6, for paths of more than 260 characters: `sdkmanager "cmake;3.31.6"`.

```sh
npm ci
npx expo prebuild --platform android
cd android && ./gradlew app:assembleDebug -PreactNativeArchitectures=arm64-v8a && cd ..
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
for port in 8081 9490 9480 7442 7881; do adb reverse tcp:$port tcp:$port; done   # again after every reconnection
npm start
```

| Port | What |
| --- | --- |
| 8081 | The app's code, from `npm start` |
| 9490 | The gateway |
| 9480 | Photos |
| 7442, 7881 | Calls: signalling and media over TCP |

**A build that starts in a few seconds, without `npm start`,** for demonstrations with the cable. Never publish it: it allows plain HTTP to `localhost`.

```sh
CIRCLEUP_LOCAL_RELEASE=1 npx expo prebuild --platform android
cd android && ./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a && cd ..
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

**Push messages** need `google-services.json` of the Firebase project in this folder before `prebuild`. It is not committed. Without it everything else works.
Calls ring through `modules/incoming-call`: at the top of the screen while the phone is used, over the whole screen while it is locked. Accepting on a locked
phone asks to unlock it first.

`android/` and `ios/` are generated and not committed. Change `app.config.ts` or `plugins/` instead, and run `prebuild` again.

**Antivirus on Windows:** if it replaces TLS certificates, Gradle cannot download. Let Java use the certificates of Windows for this one command:
`GRADLE_OPTS="-Djavax.net.ssl.trustStoreType=WINDOWS-ROOT"`.

## Security

- Sign-in happens in the phone's browser, with PKCE. The app has no secret, and its settings in `app.config.ts` are public.
- Tokens are in the phone's protected storage, readable only while it is unlocked, and are not part of a backup.
- Release builds allow TLS only. Debug builds also allow plain HTTP to `localhost`, which is the USB cable, and trust the local authority.

## Checks

`npm run verify`: contract, lint, types, unit tests and the JavaScript bundle. It needs no phone and no Android tools.
