/** Nothing leaves this origin, and nothing else is loaded, except the picture of a reported photo from object storage. */
export function contentSecurityPolicy(nonce: string, isDevelopment: boolean, storageOrigin?: string): string {
  return [
    "default-src 'self'",
    // React needs eval for its development error overlay only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    isDevelopment ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data:${storageOrigin ? ` ${storageOrigin}` : ""}`,
    "font-src 'self'",
    "connect-src 'self'",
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
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  // An address with a search or an account in it belongs in no search engine.
  "X-Robots-Tag": "noindex, nofollow",
};
