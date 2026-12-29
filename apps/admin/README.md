# CircleUp admin (CU-135 to CU-139)

Next.js app for administrators of CircleUp and of its organizations. It is also their backend for the browser (BFF): it signs
people in, keeps their tokens on the server and calls the [API gateway](../../docs/gateway.md) for them. Structure, sign-in,
security headers and tests were copied once from the [member app](../web/README.md) and adapted. Nothing is imported from there.
Task status and open points are in [docs/status/feat-admin.md](../../docs/status/feat-admin.md).

## Run it

Needs Node.js 22.18 or later, which runs the TypeScript of the fakes directly.

```sh
npm ci
npm run dev:fake     # http://localhost:3200 with a fake identity provider and gateway
```

It prints who can sign in. To use real services, copy [.env.example](.env.example) to `.env.local`, set the ID of the Cognito
client, and run `npm run dev`. Reported photos also need `STORAGE_ORIGIN`, the address that signed links lead to. The client must know both addresses: `http://localhost:3200/auth/callback` for the sign-in and
`http://localhost:3200/` for the sign-out. The gateway's certificate comes from the private CircleUp CA: start Node with
`NODE_EXTRA_CA_CERTS=<path to ca.crt>`.

## Check it

```sh
npx playwright install chromium   # once
npm run verify                    # contract, lint, unit tests, build with type check, browser tests
npm run verify lint unit          # only these
```

The tests use the ports 3210, 4111, 4211 and 4311, so they can run next to those of the member app. After a contract change, run
`npm run api:generate`.

## How it works

| Part | Where |
| --- | --- |
| Pages load data on the server with `asAdmin`. It reads the role again for every page, and sends everybody else away | `src/server/admin.ts` |
| Browser writes go to `/api/v1/...`, which forwards only the operations in one list | `src/server/bff-routes.ts` |
| Hiding what somebody may not do is a courtesy. The services decide on every request, and pages then say "You may not do this" | `unlessRefused`, `src/components/not-allowed.tsx` |
| Pages may load pictures from `STORAGE_ORIGIN`, for reported photos, and nothing else from outside this app | `src/lib/security-headers.ts` |
| Cookies are called `circleup_admin_*`, because browsers share cookies between the ports of localhost | `src/server/session.ts` |
| The menu. A page that is not built has no entry | `src/lib/sections.ts` |
| Client components write with `useAction`, which owns the idempotency key | `src/components/use-action.ts` |

To add a screen that writes, add its operation to the list, then use `useAction`. The fake gateway in `tests/fakes` needs a
handler for it, and refuses anything that breaks the OpenAPI document.
