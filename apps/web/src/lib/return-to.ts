/** Where to go after signing in. Only pages of this app; anything else becomes the start page. */
export function safeReturnTo(value: string | null | undefined): string {
  const base = "http://app.invalid";
  if (!value?.startsWith("/") || value.length > 512) return "/";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return "/";
  }
  // The parser treats "//host", "/\host" and "/<tab>/host" as another host.
  if (url.origin !== base || /^\/(auth|api|signin)(\/|$)/.test(url.pathname)) return "/";
  // Removing dot segments can leave a path that starts with two slashes.
  return url.pathname.startsWith("//") ? "/" : url.pathname + url.search;
}

export function signInPath(returnTo: string, reason?: string): string {
  const query = new URLSearchParams({ ...(reason && { reason }), returnTo: safeReturnTo(returnTo) });
  return `/signin?${query}`;
}

export function loginHref(returnTo: string): string {
  return `/auth/login?${new URLSearchParams({ returnTo: safeReturnTo(returnTo) })}`;
}
