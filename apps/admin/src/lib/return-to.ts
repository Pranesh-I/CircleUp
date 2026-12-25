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

/** The address of the page that is being shown. */
export function withQuery(path: string, query: Record<string, string | string[] | undefined>): string {
  const text = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString();
  return text ? `${path}?${text}` : path;
}

/** One value of the address of a page. "" if it is missing or there twice. */
export function textIn(query: Record<string, string | string[] | undefined>, name: string): string {
  const value = query[name];
  return typeof value === "string" ? value : "";
}

export function signInPath(returnTo: string, reason?: string): string {
  const query = new URLSearchParams({ ...(reason && { reason }), returnTo: safeReturnTo(returnTo) });
  return `/signin?${query}`;
}

export function loginHref(returnTo: string): string {
  return `/auth/login?${new URLSearchParams({ returnTo: safeReturnTo(returnTo) })}`;
}
