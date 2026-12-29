# Status: feat/group-rules (Wave 2, Track A)

Tasks CU-054 to CU-066. The criteria come from the
[implementation requirements](../requirements/implementation-requirements.md), the
[business rules](../requirements/business-rules-v1.md) and the Track A prompt in [wave-2-prompts.md](wave-2-prompts.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed. All tests run over
mTLS against a real PostgreSQL. Identity is a fake except in
[test_with_group.py](../../services/identity-svc/tests/test_with_group.py). Notification, Location and Call are fakes,
because they are not built yet.

| Task | Status | Evidence (in `services/group-svc/tests`) |
| --- | --- | --- |
| CU-054 | DONE | `test_addressed_invitations.py`, `test_models.py`, `test_app.py`; with the real contact references in `test_with_group.py`; migration `0005` |
| CU-055 | DONE | `test_manage_invitations.py` |
| CU-056 | DONE | `test_leaving.py` |
| CU-057 | DONE | `test_ownership.py` |
| CU-058 | DONE | `test_rule_store.py`; migration `0006` |
| CU-059 | DONE | `test_effective_rules.py` |
| CU-060 | DONE | `test_rule_publishing.py`; migration `0007` |
| CU-061 | DONE | `test_admin_rules.py` |
| CU-062 | DONE | `services/identity-svc/tests/test_suspension.py`; Identity's migration `0005` |
| CU-063 | DONE | `test_reports.py`; migration `0008` |
| CU-064 | DONE | `test_moderation.py`; migration `0009` |
| CU-065 | DONE | `test_membership_races.py`, with the basic cases in the files of CU-054 to CU-057 |
| CU-066 | DONE | `test_rule_scopes.py`, with the basic cases in the files of CU-058 to CU-061 |

Checked on 24 December 2026: all tests of every service, lint, types, contracts, secrets and dependencies. In the full run
two timing tests failed while the computer was busy: `test_500_sessions_are_answered_well_within_a_second` and
`test_batch_of_500_is_fast_and_in_order`. Unchanged and run alone, each passed three times out of three.

DONE for CU-056, CU-062 and CU-064 means that the requests are stored, sent and repeated, as tested with fakes. Sharing and
calls really end only when Location and Call answer them.

## Decided by the owner on 24 December 2026

- **Limit on invitations to addresses, the initial default for the MVP:** in any 24 hours, 40 requests per person and 30 per
  group. `CIRCLEUP_GROUP_INVITATIONS_PER_PERSON` and `CIRCLEUP_GROUP_INVITATIONS_PER_GROUP` change them, from 1 to 1000. Compose
  does not set them, so the defaults apply. A request counts even if the address is invalid, because Identity was asked. It does
  not count if Identity did not answer.
- **Group confirms erased account data to Identity.** See the follow-up requirement below.

## Values and choices to confirm

- **A second invitation to the same address** in a group replaces the open one.
- **The message to the invited address** contains the invitation's ID and the group's name.
- **An expired invitation to an address** gets the same answer as an unknown one. An expired link still says that it has expired.
- **Closing a group** ends every membership, also the owner's, and withdraws its open invitations. Debts can still be settled.
- **The owner of a suspended group with other members** can neither transfer it nor leave until it is reinstated.
- **Ownership goes only to an active member who meets the age rules**, in a transfer and after an account deletion.
- **A narrower scope with a lower minimum age than a wider one** is refused with `CONTRADICTORY_RULES`, not ignored.
- **Platform administrators can read** an organization's rules and audit entries, but not change those rules.
- **Reporting the same subject again** returns the person's unresolved report, unchanged.
- **Platform administrators can suspend every group.** Organization administrators suspend only their organization's groups. Reports
  of an organization's groups are handled only by that organization's administrators, as the contract says.

## Known limits

- **Notification is not built.** Each request waits in Group's `job` table and is repeated, at most hourly, until it is
  accepted or the invitation has expired. The invited address is kept until then. From the sixth failure each one is logged
  as an error, without the address.
- **Location and Call do not end sharing and calls yet.** The requests wait in the `job` tables of Group and Identity, are
  repeated at most hourly, and are logged as errors from the sixth failure on.
- **A delayed request also ends newer sharing and calls.** If it waited for hours, it ends what the person started after
  rejoining the group or after being reinstated. They can start again.
- **Group does not report `AccountDataErased` to Identity yet.** It is a follow-up requirement, below.
- **`UpdateGroup` is not built.** No task of this track covers it.
- **A search for groups by status looks at up to 1000 groups at a time**, because the status follows from the current rules. A
  page can be short or empty although there is a next one.
- **Audit messages that waited in Group's queue** are read when this version is deployed for the first time.

## Follow-up requirement: confirm the erasure of account data

No task ID yet, and not started. The steps are in [domain events](../domain-events.md#account-deletion).

- After erasing its data for a deleted account, Group sends `AccountDataErased`. It commits together with the erasure, so it is
  sent reliably, and a repeated `AccountDeleted` gives the same report without a second effect.
- Group reports only when it is finished: owned groups are passed on or closed, which can wait for Identity.
- Identity records one report for each service, and the deletion is complete only when every relevant service has reported.
  It sends `AccountDeleted` again to those that have not, and raises an alert before the deadline.
- Before building it, decide what Group must erase or pseudonymize: ended memberships, reports, and entries of the audit log,
  which cannot be changed today.
- No shared contract changes while the tracks work in parallel. The event itself already exists.

## Integration that is still missing

| Needs | From | Until then |
| --- | --- | --- |
| `RevokeSharing` | Location (Track B) | Requests wait and are repeated |
| `RevokeParticipants` | Call (Wave 3) | Requests wait and are repeated |
| `SendDirectMessage` | Notification (CU-091 onwards) | Invitations to addresses are stored but nobody is told |
| `AuthorizeReportedPhoto` is called | Media (Track C) | Group answers it, tested with a test caller only |
| `RulesChanged` is read | Location (CU-072) and Call (Wave 3) | The events wait in their queues |
| Pages for these functions | Web | They can be used through the API only |
