# Status: feat/identity (Wave 1, Identity)

Status values: OPEN, DONE, BLOCKED. The tracker rows give no acceptance criteria, so the task
text and the [implementation requirements](../requirements/implementation-requirements.md) were used.
How to use the service is in the [Identity guide](../identity.md).

| Task | Status | Evidence |
| --- | --- | --- |
| CU-020 | OPEN | The web client `circleup-dev-web` exists. `verify-sign-in.mjs` tests a real sign-in through the gateway. Open until its run passes with a genuine token |
| CU-021 | DONE | Migration `0003`; `test_accounts.py`; migration test in `packages/circleup-db` |
| CU-022 | DONE | Migration `0004`; `test_organizations.py`, including two administrators leaving at the same moment, and appointment with its audit event in one transaction |
| CU-023 | DONE | `test_tokens.py`: signature, issuer, expiry, token type, client ID and key rotation. Not yet tried with a real Cognito token (needs CU-020) |
| CU-024 | DONE | `GetPrincipal` is `ResolvePrincipal` in the contract. Reads committed state on each call |
| CU-025 | DONE | In `services/group-svc`, approved by Pranesh. Migration `0003`; `test_rule_store.py` |
| CU-026 | DONE | `GetRegistrationRules` and `rule_store.current` |
| CU-027 | DONE | `RegisterAccount`; age boundaries, also under stricter rules |
| CU-028 | DONE | 500 accounts, measured as elapsed time over mTLS with the 1-second limit of the callers: 0.23 to 0.48 s, and up to 0.75 s on an overloaded computer. The median must stay below 0.5 s. `BatchGetProfiles` uses a fake Group until `feat/group` is merged |
| CU-029 | DONE | Design approved by Pranesh. `test_principal.py`, `test_access.py` |
| CU-030 | DONE | `test_tokens.py`, `test_rules.py`, `test_accounts.py` |
| CU-031 | DONE | `test_access.py`: each caller against each method, and denials across organizations |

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
- Defaults that nobody has decided: invitations last 7 days, codes 10 minutes with 5 tries.
- OPEN-21 stays open. Internal methods that name an account in the request still trust the services
  on their caller list.
- `scripts/db/new-revision.mjs` fails for every service, because it does not find `circleup_events`. It is
  a shared file, so it is not fixed here.
