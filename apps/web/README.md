# CircleUp member web (CU-041 to CU-046)

Next.js app for members. It is also their backend for the browser (BFF): it signs people in,
keeps their tokens on the server and calls the [API gateway](../../docs/gateway.md) for them.
Task status and open points are in [docs/status/feat-web.md](../../docs/status/feat-web.md).

## Run it

Needs Node.js 22.12 or later.

```sh
npm ci
npm run dev:fake     # http://localhost:3000 with a fake identity provider and gateway
```

It prints who can sign in and a registration link. To use real services, copy
[.env.example](.env.example) to `.env.local`, set the ID of the Cognito client
`circleup-dev-web`, and run `npm run dev`.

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
| Invitation tokens travel in the link's fragment, never in a URL a server sees | `src/components/link-token.ts` |

To add a screen that writes, add its operation to the list, then use `useAction`. The fake
gateway in `tests/fakes` needs a handler for it, and refuses anything that breaks the OpenAPI document.

The gateway's certificate comes from the private CircleUp CA. Start Node with
`NODE_EXTRA_CA_CERTS=<path to ca.crt>`.
