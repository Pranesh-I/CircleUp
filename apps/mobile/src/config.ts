import Constants from "expo-constants";

/** `mapOrigin` may be empty. Then there is no map, and the list below it shows everything. */
interface Config { mapOrigin: string; apiUrl: string; livekitOrigin: string; storageOrigin: string; webOrigin: string; oidcIssuer: string; oidcClientId: string }
/** Set at build time in app.config.ts. */
export const config = Constants.expoConfig!.extra as Config;
