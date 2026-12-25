# CircleUp member web (CU-041 to CU-046)

Next.js app for members. It is also their backend for the browser (BFF): it signs people in,
keeps their tokens on the server and calls the [API gateway](../../docs/gateway.md) for them.
Task status and open points are in [docs/status/feat-web.md](../../docs/status/feat-web.md) (sign-in, groups and invitations) and
[docs/status/feat-web-features.md](../../docs/status/feat-web-features.md) (members and photos),
[docs/status/feat-web-expenses.md](../../docs/status/feat-web-expenses.md) (expenses),
[docs/status/feat-web-events.md](../../docs/status/feat-web-events.md) (events),
[docs/status/feat-web-locations.md](../../docs/status/feat-web-locations.md) (map and live locations) and
[docs/status/feat-web-calls.md](../../docs/status/feat-web-calls.md) (calls).

## Run it

Needs Node.js 22.12 or later.

```sh
npm ci
npm run dev:fake     # http://localhost:3000 with a fake identity provider and gateway
```

It prints who can sign in and a registration link. To use real services, copy
[.env.example](.env.example) to `.env.local`, set the ID of the Cognito client
`circleup-dev-web`, and run `npm run dev`. Photos also need `STORAGE_ORIGIN`, the address that signed links lead to, the map needs `MAP_ORIGIN`, and calls need `LIVEKIT_ORIGIN`.
The fake LiveKit of `dev:fake` passes real sound and pictures on through a hidden Chromium, so it needs the browser that the next section installs.

## Check it

```sh
npx playwright install chromium   # once
npm run verify                    # contract, lint, unit tests, build with type check, browser tests
npm run verify lint unit          # only these
```

After a contract change, run `npm run api:generate`.

## How it works

| Part | Where |
| --- | --- |
| Pages load data on the server with `asMember`, which also handles missing sign-in or registration | `src/server/member.ts` |
| Browser writes go to `/api/v1/...`, which forwards only the operations in one list | `src/server/bff-routes.ts` |
| CSRF check: exact `Origin` and a token per session | `src/server/csrf.ts` |
| Access tokens, refresh and one repeat after a 401 | `src/server/gateway.ts` |
| Sessions, behind an interface | `src/server/session-store.ts` |
| Client components write with `useAction`, which owns the idempotency key | `src/components/use-action.ts` |
| Something that cannot be undone asks first | `src/components/confirm-action.tsx` |
| Photos: the browser talks to storage directly, with links that it asks for right before use and never keeps | `src/lib/photo-upload.ts`, `src/components/use-signed-image.ts` |
| Money is `bigint` in the currency's smallest unit, and a decimal string only on the screen. Never a floating-point number | `src/lib/money.ts` |
| An event's time is entered and shown in the event's own time zone, and also in the device's if that differs | `src/lib/event-time.ts` |
| Buttons are disabled until the page's JavaScript runs. Use `Button`, not `<button>`: otherwise an early click loses the entry and puts it into the address | `src/components/button.tsx` |
| Live positions reach the browser through one stream, which ends with the session and never outlives its access token. The page forgets them after two seconds of silence | `src/server/live-stream.ts`, `src/lib/live-feed.ts` |
| The map comes through this server, so its provider never learns who looks at it. Everything on it is also in a list | `src/server/map-source.ts` |
| Calls: the token goes from the answer to "join" straight into the address of LiveKit's WebSocket. It is not kept, logged or shown, and web requests to LiveKit, which would repeat it, are refused | `src/lib/call-connection.ts` |
| Only the page of a call may use the microphone, the camera and LiveKit. Browsers keep what the first page allowed, so the way in and out is a full page load: use `HardLink` or `loadPage` | `src/lib/security-headers.ts`, `calls/[callId]/own-document.ts` |
| Pages may reach `STORAGE_ORIGIN` besides this app, a call's page also `LIVEKIT_ORIGIN`, and nothing else | `src/lib/security-headers.ts` |
| Links say when the next page is loading. There is no `loading.tsx`, see the reason in the file | `src/components/link.tsx` |
| Invitation tokens travel in the link's fragment, never in a URL a server sees | `src/components/link-token.ts` |

## Sign-out and Cognito

Sign-out deletes the session here first; nothing afterwards can undo that. Then the app asks Cognito to revoke the refresh
token. A temporary failure (no answer, 429 or 5xx) is repeated 3 times, after 0.5, 2 and 8 seconds. A refusal is not. The
person waits at most 3 seconds for this. Each failure is logged as `token_revocation_failed` with its kind, error
name, code, status and attempt, and `final: "yes"` on the last one. The token and Cognito's text are never logged.

**Revocation is not guaranteed:**

- The attempts live in memory. If the app restarts or crashes in between, the rest is lost and nothing is logged. The token is
  deliberately not stored for later.
- If Cognito stays unreachable for all attempts, the refresh token stays valid until it expires, 5 days after sign-in.
- Revoking does not end an access token that was already issued. CircleUp checks access tokens by their signature,
  without asking Cognito, so a stolen one works until it expires, up to 60 minutes.

If a token may be stolen, use **sign out everywhere** or suspend the account: Identity then refuses every earlier sign-in on
the next request, whatever Cognito does.

To add a screen that writes, add its operation to the list, then use `useAction`. The fake
gateway in `tests/fakes` needs a handler for it, and refuses anything that breaks the OpenAPI document.

The gateway's certificate comes from the private CircleUp CA. Start Node with
`NODE_EXTRA_CA_CERTS=<path to ca.crt>`.
