/** The page of one call. The only one with a microphone, a camera and a connection to LiveKit. */
export const isCallPage = (path: string) => /^\/groups\/[^/]+\/calls\/[^/]+\/?$/.test(path);

/** `livekitOrigin` belongs to the call page only. It must stay one wss address: LiveKit's library would otherwise repeat the token in web requests. */
export function contentSecurityPolicy(nonce: string, isDevelopment: boolean, storageOrigin?: string, livekitOrigin?: string): string {
  // Photos travel between the browser and object storage. Besides calls, nothing else leaves this origin.
  const storage = storageOrigin ? ` ${storageOrigin}` : "";
  return [
    "default-src 'self'",
    // React needs eval for its development error overlay only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    isDevelopment ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data:${storage}`,
    "font-src 'self'",
    `connect-src 'self'${storage}${livekitOrigin ? ` ${livekitOrigin}` : ""}`,
    "worker-src 'self'", // The map draws in one.
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // Not no-referrer: that would make browsers send `Origin: null` on our own form posts.
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
  "Cross-Origin-Opener-Policy": "same-origin",
};
export const CALL_PERMISSIONS = "camera=(self), microphone=(self), geolocation=(self)";
