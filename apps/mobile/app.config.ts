import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";

/**
 * Nothing here is secret: an app can be unpacked by anybody. The defaults are the development setup with a phone on a USB cable
 * (README.md). CIRCLEUP_DEV_CA names the certificate of the local authority on this computer; it is read at build time and never committed.
 */
const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

/** Firebase's description of this app, not committed. Without it the app builds and works, but cannot receive push messages. */
const FIREBASE = "./google-services.json";

/** Built into the app. "Atkinson" is the present look; the new design has "Baloo 2" for headings and "Inter" for everything else. */
const FONTS: Record<string, { file: string; weights: Record<string, number> }> = {
  Atkinson: { file: "AtkinsonHyperlegibleNext", weights: { Regular: 400, SemiBold: 600, Bold: 700 } },
  "Baloo 2": { file: "Baloo2", weights: { SemiBold: 600, Bold: 700, ExtraBold: 800 } },
  Inter: { file: "Inter", weights: { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700 } },
};

const config: ExpoConfig = {
  name: "CircleUp",
  slug: "circleup",
  scheme: "circleup",
  version: "0.1.0",
  orientation: "portrait",
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  ios: { bundleIdentifier: "app.circleup.mobile", supportsTablet: false },
  android: {
    package: "app.circleup.mobile",
    ...(existsSync(FIREBASE) && { googleServicesFile: FIREBASE }),
    allowBackup: false, // Tokens and photos must not travel to a backup.
    // Libraries ask for these. Photos come from the system's own picker, which needs no permission.
    blockedPermissions: [
      "READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "READ_MEDIA_AUDIO", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "READ_MEDIA_VISUAL_USER_SELECTED",
    ].map((name) => `android.permission.${name}`),
    adaptiveIcon: { backgroundColor: "#0a5a66", foregroundImage: "./assets/android-icon-foreground.png" },
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-web-browser",
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#0a5a66", defaultChannel: "general", sounds: ["./assets/sounds/ring.wav"] }],
    ["expo-font", {
      android: { fonts: Object.entries(FONTS).map(([fontFamily, { file, weights }]) => ({
        fontFamily, fontDefinitions: Object.entries(weights).map(([name, weight]) => ({ path: `./assets/fonts/${file}-${name}.ttf`, weight })),
      })) },
      ios: { fonts: Object.values(FONTS).flatMap(({ file, weights }) => Object.keys(weights).map((name) => `./assets/fonts/${file}-${name}.ttf`)) },
    }],
    "@livekit/react-native-expo-plugin",
    ["@config-plugins/react-native-webrtc", {
      cameraPermission: "CircleUp uses the camera in video calls, when you turn it on.",
      microphonePermission: "CircleUp uses the microphone in calls, when you turn it on.",
    }],
    "@maplibre/maplibre-react-native",
    // Sharing goes on behind a notification that cannot be missed. That needs no permission for the location "all the time".
    ["expo-location", {
      isAndroidForegroundServiceEnabled: true, androidForegroundServiceIcon: "./assets/notification-icon.png",
      locationWhenInUsePermission: "CircleUp shows your location to a group for as long as you choose, or where you put a pin.",
      locationAlwaysPermission: false, locationAlwaysAndWhenInUsePermission: false, motionUsagePermission: false, locationFullAccuracyPermission: false,
    }],
    "./plugins/with-long-paths.js",
    ["./plugins/with-development-network", { authority: process.env.CIRCLEUP_DEV_CA, isLocalRelease: process.env.CIRCLEUP_LOCAL_RELEASE === "1" }],
  ],
  extra: {
    apiUrl: env("CIRCLEUP_API_URL", "http://localhost:9490"),
    livekitOrigin: env("CIRCLEUP_LIVEKIT_ORIGIN", "ws://localhost:7442"),
    storageOrigin: env("CIRCLEUP_STORAGE_ORIGIN", "http://localhost:9480"),
    // Where invitation links lead: the web app.
    webOrigin: env("CIRCLEUP_WEB_ORIGIN", "http://localhost:3000"),
    // Who has the map tiles learns the address of the phone and which area it shows. ADR-022 wants them to come through our own server.
    mapOrigin: env("CIRCLEUP_MAP_ORIGIN", ""),
    oidcIssuer: env("CIRCLEUP_OIDC_ISSUER", "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p"),
    oidcClientId: env("CIRCLEUP_OIDC_CLIENT_ID", "7js93n4rrtsr5m1j7j76fa7ua0"),
  },
};
export default config;
