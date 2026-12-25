# Status: fix/web-verify-timing

Repairs `web-verify`, which failed in CI from 25 December 2026: twice in `upload.spec.ts:110`, once in `groups.spec.ts:103`. Based on
`release/v1.0.0` at 4bd6d5b. No tracker task of its own. It corrects CU-114 and the forms before it.

**Status: DONE** locally. The CI run of the pull request is the last proof.

## Cause

The server sends pages whose buttons look ready before their JavaScript has arrived. On a slow computer the tests clicked in between.

- **Forms: a defect of the app.** The browser submitted the form by itself. The page loaded again, the entry was lost, and what had been
  entered was in the address (`?photo=lake.png&caption=`). On other pages this could be a name, an email address, a phone number or a code.
- **Links: only the test.** An early click loads the whole page, which is fine for a person but shows no "Loading…".

## Change

- `Button` and the photo tiles are disabled until the page reacts to them. A disabled submit button also stops the Enter key.
- The tests' `signIn` waits until the page is ready. No retry, no longer time limit, no weaker check.
- `e2e/slow-start.spec.ts` holds the JavaScript back and checks that nothing is lost, sent or put into an address, and that no
  button in the server's HTML is enabled.

## Evidence

On macOS with Node 24, against the fakes, which do not prove that the real services work:

| Check | Before | After |
| --- | --- | --- |
| The two tests with the JavaScript 1.5 s late | 2 of 2 failed | Covered by the next line |
| All browser tests with every script 0.8 s late | Not run | 60 of 60 passed |
| The two tests with a CPU slowed 6 times | 6 of 12 failed | Passed, among 48 of 48 with the other upload tests and the new ones |
| The three new tests | 3 of 3 failed | Passed |
| `npm run verify` | | Passed in full |

Some of the failures with the slowed CPU had another reason: Playwright missed requests when a test began to intercept them while the
page was still changing after the sign-in. Waiting for the page prevents that too.

## Open

- Without JavaScript the buttons stay disabled. The app did not work without it before either.
- The CI log could not be read without signing in, so the cause was found by reproducing the failures, not in the log.
