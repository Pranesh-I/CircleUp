import "server-only";

/** One JSON line. Pass names and codes only: never tokens, cookies, addresses or request bodies. */
export function logFailure(event: string, detail: Record<string, string | number | undefined>): void {
  console.error(JSON.stringify({ level: "error", event, ...detail }));
}
