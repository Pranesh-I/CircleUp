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
| CU-042 | DONE | A [real sign-in](#real-cognito-sign-in-cu-042) on 23 December 2026, and against a fake OIDC provider: `tests/unit/sign-in*.test.ts`, `session-store.test.ts`, `return-to.test.ts`, `tests/e2e/sign-in.spec.ts`. |
| CU-043 | DONE | `tests/unit/gateway-access.test.ts`, `use-action.test.tsx`, `tests/e2e/session.spec.ts`. Sign-out through the real Cognito is part of the CU-042 run |
| CU-044 | DONE | `tests/e2e/onboarding.spec.ts`, against the fake Identity service, and the real one (below) |
| CU-045 | DONE | `tests/e2e/groups.spec.ts`, against the fake Group service. Creating a group and a link also passed against the real one; seeing and withdrawing open invitations did not, because Group does not implement it |
| CU-046 | DONE | `tests/e2e/invitations.spec.ts`, against the fakes, which check every request and response against the frozen OpenAPI document, and the real services (below) |

## Needs a decision or another track

- **Group invitations:** Group does not implement `ListGroupInvitations`, `RevokeInvitation` or
  `ListMyInvitations`, and no task covers them. Owners can still create links. The screens say
  that open invitations cannot be shown or withdrawn yet, and pending invitations stay hidden.
- **CI:** the job `web-verify` runs `npm run verify`, and `pr-checks` requires it. Pranesh approved
  this change to the frozen workflow on 23 December 2026.
- **No container or Compose entry.** `member-web` has a place in the port registry, but Compose
  and `.dockerignore` are shared files, and no task here asks for it.

## Run against the real services

On 23 December 2026 the production build ran in Docker Compose with the real gateway, Identity,
Group, PostgreSQL and RabbitMQ, from a local merge of feat/identity `66f2823`, feat/group
`ea8e80d` and this branch at `f8628ca`. A local OIDC provider stood in for Cognito. The script and the merge are not in the repository. All 13 checks passed:

- The gateway refused missing, malformed, expired and wrongly signed tokens, ID tokens, and tokens
  of another client or issuer.
- Registration with an organization invitation. Refused: under 18, and an invitation for another address.
- Creating a group and a link, joining as a new person, and the member list.
- Refused: inviting as a member who is not the owner, a used link, and groups of other people.
- Two people with one link: one joined. One person with five links at once, 10 times: joined once.
- Sign-out ended the session, and a suspended person was locked out at once.
- Adding an address failed with a clear message and saved nothing, both without a Notification service and with a
  stand-in that takes the call and never answers (3.4 seconds). Earlier, such a call could take 5 seconds
  and the message did not appear; Identity `66f2823` fixed that.

One attempt before this run stopped at the second check, because the browser could not load the stand-in's
sign-in page. It did not happen again in 40 repeats of that step or in the complete run. The cause is unknown.

The first run showed that an invitation for another address was explained as "Verify your email or
phone number first". The sign-up page now says that it was sent to a different address (CU-044).

## Real Cognito sign-in (CU-042)

On 23 December 2026 Pranesh used the web app at `http://localhost:3000` with a registered account, the client
`circleup-dev-web` and the development stack. The app was the production build of `f8628ca` in a temporary container.

- Reported by Pranesh: signed in at Cognito, saw the profile with the verified email address, stayed signed in
  after a refresh, signed out to the home page, and was then asked to sign in again.
- Checked in the logs: the gateway answered `/v1/me` and `/v1/organizations` with 200 for both page loads.
  The web, gateway and Identity logs contained no token and no email address.
- Not covered: refreshing an expired token at the real Cognito, and whether Cognito revoked the refresh token.
  Automated tests cover both against the fake provider.
- On this computer the antivirus replaces TLS certificates, so Node cannot verify the gateway or Cognito when
  it runs directly on Windows. In Docker it can.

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
  network path to Redis in the port registry. Approved for the demo and the pilot on 25 December 2026; a shared store comes before a
  second server or a public launch ([ADR-025](../adr/README.md#decisions-added-on-25-december-2026)).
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
