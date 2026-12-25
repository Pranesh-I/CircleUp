import Constants from "expo-constants";

interface Config { apiUrl: string; livekitOrigin: string; oidcIssuer: string; oidcClientId: string }
/** Set at build time in app.config.ts. */
export const config = Constants.expoConfig!.extra as Config;
