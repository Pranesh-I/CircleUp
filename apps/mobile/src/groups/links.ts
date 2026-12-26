/** Invitation links. The secret stands after the #, so no server sees it, and it is kept only in memory: not in the navigation or on the phone's storage. */
export type LinkKind = "invite" | "onboarding";

const waiting: Partial<Record<LinkKind, string>> = {};
const MAX = 1024;

/** Accepts https://.../invite#secret, circleup://invite#secret, and the same as a path. */
export function readLink(text: string): { kind: LinkKind; token: string } | undefined {
  const found = /(?:^|\/)(invite|onboarding)\/?(?:\?[^#]*)?#(\S+)$/.exec(text.trim());
  if (!found?.[1] || !found[2]) return undefined;
  let token = found[2];
  try {
    token = decodeURIComponent(token);
  } catch {
    // Keep it as it is; the server decides.
  }
  return token.length <= MAX ? { kind: found[1] as LinkKind, token } : undefined;
}

/** As the web app makes it. */
export const linkFor = (origin: string, kind: LinkKind, token: string) => `${origin}/${kind}#${encodeURIComponent(token)}`;

export function keepLink(text: string): LinkKind | undefined {
  const link = readLink(text);
  if (link) waiting[link.kind] = link.token;
  return link?.kind;
}
export const waitingToken = (kind: LinkKind) => waiting[kind];
export function forgetToken(kind: LinkKind): void {
  delete waiting[kind];
}
