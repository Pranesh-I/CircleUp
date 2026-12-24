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
| CU-055 | OPEN: tests not run yet | `test_manage_invitations.py` |
| CU-056 | OPEN: tests not run yet | `test_leaving.py` |
| CU-057 | OPEN: tests not run yet | `test_ownership.py` |
| CU-058 | OPEN: tests not run yet | `test_rule_store.py`; migration `0006` |
| CU-059 | OPEN: tests not run yet | `test_effective_rules.py` |
| CU-060 | OPEN: tests not run yet | `test_rule_publishing.py`; migration `0007` |
| CU-061 | OPEN: tests not run yet | `test_admin_rules.py` |
| CU-062 | OPEN: tests not run yet | `services/identity-svc/tests/test_suspension.py`; Identity's migration `0005` |
| CU-063 | OPEN: tests not run yet | `test_reports.py`; migration `0008` |
| CU-064 | OPEN: tests not run yet | `test_moderation.py`; migration `0009` |
| CU-065 | OPEN: tests not run yet | `test_membership_races.py`, with the basic cases in the files of CU-054 to CU-057 |
| CU-066 | OPEN: tests not run yet | `test_rule_scopes.py`, with the basic cases in the files of CU-058 to CU-061 |

## Values and choices to confirm

- **Limit on invitations to addresses:** in any 24 hours, 40 requests per person and 30 per group. Nobody had set a number.
  A request counts even if the address is invalid, because Identity was asked. It does not count if Identity did not answer.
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
- **Group does not report `AccountDataErased` to Identity.** The event is not used by Group until that is decided.
- **`UpdateGroup` is not built.** No task of this track covers it.
- **A search for groups by status looks at up to 1000 groups at a time**, because the status follows from the current rules. A
  page can be short or empty although there is a next one.
- **Audit messages that waited in Group's queue** are read when this version is deployed for the first time.
