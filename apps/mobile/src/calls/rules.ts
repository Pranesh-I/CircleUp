/** Call names people `<account ID>_<seat ID>`. The account ID may contain an underscore. */
export const accountOf = (identity: string) => identity.slice(0, Math.max(0, identity.lastIndexOf("_")));

/** The API's address must be the configured one: scheme, host and port, and nothing else. A trailing slash is allowed. Without TLS only over the USB cable. */
export const isLiveKit = (serverUrl: string, origin: string) => /^(wss:\/\/[^/?#@]+|ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(origin) && serverUrl.replace(/\/$/, "") === origin;
