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

## Values and choices to confirm

- **Limit on invitations to addresses:** in any 24 hours, 40 requests per person and 30 per group. Nobody had set a number.
  A request counts even if the address is invalid, because Identity was asked. It does not count if Identity did not answer.
- **A second invitation to the same address** in a group replaces the open one.
- **The message to the invited address** contains the invitation's ID and the group's name.
- **An expired invitation to an address** gets the same answer as an unknown one. An expired link still says that it has expired.

## Known limits

- **Notification is not built.** Each request waits in Group's `job` table and is repeated, at most hourly, until it is
  accepted or the invitation has expired. The invited address is kept until then. From the sixth failure each one is logged
  as an error, without the address.
