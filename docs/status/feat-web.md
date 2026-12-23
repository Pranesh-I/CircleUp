# Status: feat/web (Wave 1, member web)

Tasks CU-041 to CU-046. The repository defines no complete acceptance criteria per task, so
the criteria below were written before each task was started. They derive from the
[implementation requirements](../requirements/implementation-requirements.md), the
[ADR register](../adr/README.md), the [business rules](../requirements/business-rules-v1.md)
and the [API contracts](../api-contracts.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its checks ran
and passed.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-041 | DONE | `tests/unit/api-client.test.ts`, `tests/unit/config.test.ts`, contract drift check, production build |
| CU-042 | BLOCKED | Built and passing against a fake OIDC provider: `tests/unit/sign-in*.test.ts`, `session-store.test.ts`, `return-to.test.ts`, `tests/e2e/sign-in.spec.ts`. The web client `circleup-dev-web` exists. Blocked on criterion 6: no real sign-in has been completed yet |
| CU-043 | DONE | `tests/unit/gateway-access.test.ts`, `use-action.test.tsx`, `tests/e2e/session.spec.ts`. Sign-out at the real Cognito endpoint belongs to the CU-042 blocker |
| CU-044 | DONE | `tests/e2e/onboarding.spec.ts`, against the fake Identity service. Identity itself is Track A |
| CU-045 | DONE | `tests/e2e/groups.spec.ts`, against the fake Group service. Group itself is Track B |
| CU-046 | DONE | `tests/e2e/invitations.spec.ts`, against the fakes, which check every request and response against the frozen OpenAPI document |

## Needs a decision or another track

- **Cognito (blocks CU-042):** a person must complete a real sign-in through the client
  `circleup-dev-web`. The Identity track created the client and runs this test with CU-020.
- **Group invitations:** Group does not implement `ListGroupInvitations`, `RevokeInvitation` or
  `ListMyInvitations`, and no task covers them. Owners can still create links. The screens say
  that open invitations cannot be shown or withdrawn yet, and pending invitations stay hidden.
- **CI does not run the web tests.** The workflow and `check.mjs` cover
  Python only, and shared CI files are frozen. A job needs `npm ci`,
  `npx playwright install --with-deps chromium` and `npm run verify` in `apps/web`.
- **Not run against the real services.** They return `UNIMPLEMENTED` on this branch. The gate
  (CU-047 onwards) should repeat the flows after Identity and Group are merged.
- **No container or Compose entry.** `member-web` has a place in the port registry, but Compose
  and `.dockerignore` are shared files, and no task here asks for it.

## Agreements other tracks should know

- Link formats: `<origin>/onboarding#<organization invitation token>` and
  `<origin>/invite#<group invitation token>`. Messages that Identity or Notification send should use them.
- `INVITATION_INVALID`, `INVITATION_EXPIRED`, `AGE_NOT_ELIGIBLE`, `GROUP_FULL`,
  `CONTACT_NOT_VERIFIED` and `GROUP_NOT_ACTIVE` are the refusals the screens explain. A code
  that fails to verify a contact shows the API's own message.
- Defaults where nothing is specified: 60 minutes idle and 12 hours maximum per session
  (configurable), and at most 100 characters for names in the forms.

## Known limits

- Sessions are in the memory of one process. A restart signs everybody out, and two instances
  would not share sessions. `SessionStore` is the place for a shared store; the web app has no
  network path to Redis in the port registry.
- Until CU-051 stores idempotency results, a person who retries after a lost answer can create
  a duplicate. The web app already sends the right key.
- Not built, because no task here asks for it: leaving a group, removing members, transferring
  ownership, inviting by email or phone, and answering organization invitations with an existing account.

## Acceptance criteria

### CU-041: scaffold

1. A Next.js, TypeScript (strict) and Tailwind app in `apps/web` builds for production, with
   exact, locked dependencies and no known vulnerability.
2. The API types are generated from the frozen `openapi.v1.json`, and a check detects drift.
3. The API client creates one `Idempotency-Key` per user action and repeats it on a retry. A
   write without a key is refused before it is sent.
4. Every failure, including one that is not in the gateway's format, becomes one error type.
5. The route layout separates public pages from member pages. Every page has a
   Content-Security-Policy with a nonce per request.
6. The app refuses to start with missing or unsafe configuration. No setting reaches the browser.

### CU-042: sign-in and session

1. Authorization code flow with PKCE (S256), state and nonce. The ID token's signature,
   issuer, audience, expiry and nonce are verified.
2. Tokens stay on the server. The browser gets one random session ID in a cookie that is
   `HttpOnly`, `SameSite=Lax` and, on https, `Secure` with the `__Host-` prefix.
3. Each sign-in creates a new session ID. Sessions end after being idle and at a maximum age.
4. A callback this browser did not start, a reused attempt and a redirect to another site are refused.
5. Failures lead to a page that explains them and offers another attempt.
6. A real sign-in through Cognito managed login succeeds.

### CU-043: CSRF, refresh, errors and sign-out

1. A write is refused unless it has this app's exact `Origin` and the session's CSRF token. The
   cookie is `SameSite=Lax` in addition.
2. A browser can reach only the listed operations. Administration routes and other paths are not forwarded.
3. An expiring or refused access token is refreshed once, also for simultaneous requests. If
   the provider refuses, the session ends. If the provider is down, the session is kept.
4. A write is never repeated automatically after an unclear outcome. The person's own retry
   sends the same idempotency key.
5. Every failure is explained in plain words, with no internal detail, and typed text stays in the form.
6. Sign-out ends the session here at once, even if the provider is down, then revokes the
   refresh token and ends the provider's session. A late refresh cannot bring the session back.

### CU-044: onboarding and profile activation

1. An invited person can sign in, enter a name, date of birth and organization invitation, and
   gets an active account. Any member page leads an unregistered person there.
2. The invitation from a link is filled in. It is in the link's fragment, so it reaches no
   server log, and it leaves the address bar at once.
3. The server decides on age. The form checks only what it can know. The date of birth is
   never shown again, and age is described as declared, never as verified.
4. Refusals appear at the field they concern, and typed text is kept.
5. The profile shows and changes the name, adds and verifies an email address or phone number,
   and lists organizations. A suspended person gets an explanation and can sign out.

### CU-045: groups and invitation links

1. A member sees a paged list of their groups with status and size, and can create a group,
   optionally in one of their own organizations.
2. The owner can create an invitation link, copy it, see open invitations and withdraw one.
   Other members are told that only the owner can invite.
3. The link is shown once, because the API returns its token once. The token is in the fragment.
4. A retry after an unclear outcome does not create a second group.

### CU-046: accepting invitations and group membership

1. An invitation link works for people who are signed out, unregistered or registered, and
   survives signing in and registering. It shows the group, the inviter and the size before
   the person joins or declines.
2. Invitations sent to a verified address can be answered from the group list.
3. A group shows its members, their roles and join times. Names that the API leaves out are
   shown as unknown, not as an error. The page works without any names.
4. Each refusal is explained and another attempt stays possible where it makes sense.
5. A group the person does not belong to looks the same as one that does not exist.
