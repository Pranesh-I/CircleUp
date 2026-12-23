# Status: feat/identity (Wave 1, Identity)

Status values: OPEN, DONE, BLOCKED. The tracker rows give no acceptance criteria, so the task
text and the [implementation requirements](../requirements/implementation-requirements.md) were used.
How to use the service is in the [Identity guide](../identity.md).

| Task | Status | Evidence |
| --- | --- | --- |
| CU-020 | DONE | Web client `circleup-dev-web`, and a real sign-in through the gateway on 23 December 2026; see [below](#real-cognito-sign-in-cu-020) |
| CU-021 | DONE | Migration `0003`; `test_accounts.py`; migration test in `packages/circleup-db` |
| CU-022 | DONE | Migration `0004`; `test_organizations.py`, including two administrators leaving at the same moment, and appointment with its audit event in one transaction |
| CU-023 | DONE | `test_tokens.py`: signature, issuer, expiry, token type, client ID and key rotation. A genuine Cognito token is accepted, and a genuine ID token and a changed signature are refused |
| CU-024 | DONE | `GetPrincipal` is `ResolvePrincipal` in the contract. Reads committed state on each call |
| CU-025 | DONE | In `services/group-svc`, approved by Pranesh. Migration `0003`; `test_rule_store.py` |
| CU-026 | DONE | `GetRegistrationRules` and `rule_store.current` |
| CU-027 | DONE | `RegisterAccount`; age boundaries, also under stricter rules |
| CU-028 | DONE | 500 accounts, measured as elapsed time over mTLS with the 1-second limit of the callers: 0.23 to 0.48 s, and up to 0.75 s on an overloaded computer. The median must stay below 0.5 s. `BatchGetProfiles` with the real Group is tested on `feat/group` (`test_with_group.py`) |
| CU-029 | DONE | Design approved by Pranesh. `test_principal.py`, `test_access.py` |
| CU-030 | DONE | `test_tokens.py`, `test_rules.py`, `test_accounts.py` |
| CU-031 | DONE | `test_access.py`: each caller against each method, and denials across organizations |

## Real Cognito sign-in (CU-020)

Pranesh ran `verify-sign-in.mjs --register --grant-admin` against the development stack. The results were
then checked in the database, the gateway log and RabbitMQ.

| Request | Answer |
| --- | --- |
| `GET /v1/me` with no token, a malformed one, the ID token, or a changed signature | 401 |
| `GET /v1/me` with the genuine access token, before registration | 403 `ACCOUNT_NOT_REGISTERED` |
| `POST /v1/accounts` with an unknown invitation | 404 `INVITATION_INVALID` |
| `POST /v1/accounts` with the real invitation, then again | 201, then 409 |
| `GET /v1/me` after registration | 200 |
| `GET /v1/admin/accounts` before and after the operator's grant | 403, then 200 |
| Appointing the organization's administrator | 200 |

- **Database:** one active account in region IN with a verified email address. The invitation is `ACCEPTED` by
  that account. The account is `ADMIN` of the organization and a platform administrator.
- **Events:** registration publishes none. The appointment wrote one `audit.recorded` event, published 0.33 seconds
  later at the first attempt. It waits in `group-svc.audit.recorded`, because Group does not store audit entries yet.
- **Logs:** no token and no email address in the gateway and Identity logs.
- **Not covered by this run:** an expired token and an invitation used by a second person. Automated tests cover both.

## Shared files changed, with approval

`packages/circleup-grpc` (signed principal, `cryptography` in the locks), `gateway` authentication, one
added field `signed_principal` in `ResolvePrincipalResponse`, and three variables for identity-svc in Compose.

## For the other tracks

- **Every track:** public methods now need a signed principal. Handlers do not change. In tests that
  call over a channel, use `actor_var.set(signed_actor(pki, "a1"))` from `circleup_grpc.testing`.
- **Group (`feat/group`):** both branches add migration `0003` to group-svc. Whoever merges second
  renumbers. `rule_store.compose` then implements the `RuleSource` seam in `rules.py`.

## Open points

- `DeleteMyAccount` returns `NOT_IMPLEMENTED`. No task row covers it, and it needs the erasure reports
  of all services.
- Suspension takes effect on the next request. Ending running calls and sharing is CU-062.
- Invitations and codes fail with 503 until Notification exists (CU-091 onwards). The operator command
  creates invitations meanwhile.
  The call to Notification may take 3 seconds at most. Before, a call that hung used all of the caller's
  5 seconds, and the person got a timeout (504) instead of the 503 (found by the Web end-to-end test).
- Defaults that nobody has decided: invitations last 7 days, codes 10 minutes with 5 tries.
- OPEN-21 stays open. Internal methods that name an account in the request still trust the services
  on their caller list.
- `scripts/db/new-revision.mjs` fails for every service, because it does not find `circleup_events`. It is
  a shared file, so it is not fixed here.
