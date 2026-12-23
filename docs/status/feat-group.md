# Status: feat/group (Wave 1, Group track)

Tasks CU-032 to CU-040. The task rows have no written acceptance criteria, so the criteria below
come from the [implementation requirements](../requirements/implementation-requirements.md), the
[business rules](../requirements/business-rules-v1.md) and the
[role table](../contract-coverage.md#group-role-table-d1).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its tests ran and passed.
All tests run over mTLS against a real PostgreSQL. Most use a fake Identity
([fake_identity.py](../../services/group-svc/tests/fake_identity.py)), which can fail on demand. The real
Identity is tested in [test_with_group.py](../../services/identity-svc/tests/test_with_group.py).

| Task | Status | Evidence (in `services/group-svc/tests`) |
| --- | --- | --- |
| CU-032 | DONE | `test_models.py`; migration `0004` passes the shared upgrade, downgrade and model comparison |
| CU-033 | DONE | `test_create.py` |
| CU-034 | DONE | `test_read.py` |
| CU-035 | DONE | `test_invitations.py`, first section |
| CU-036 | DONE | `test_invitations.py`, second section. Links only; see the limits |
| CU-037 | DONE | `test_invitations.py`, third section |
| CU-038 | DONE | `test_invitations.py`, last section |
| CU-039 | DONE | `test_members.py` |
| CU-040 | DONE | Every cell of the role table passes (`test_authorize.py`), also with stored rules and the real Identity. 500 sessions: median 0.33 s, slowest 0.78 s; see [criterion 4](#cu-040-authorize) |

## Combined with the Identity track

This branch contains `feat/identity`, so merge that one first.

1. **Rules.** `StoredRules` in `rules.py` reads the published revisions. The defaults are now only in Identity's
   migration `0003`. All scopes are read in one query: one query per organization took 1.3 to 7 seconds for
   500 groups, and callers wait only 1 second.
2. **Migrations.** Identity's rule revisions stay `0003`, because they are already applied. Groups are `0004`.
3. **Signed users.** The tests call with a principal signed by Identity, as every public method now requires.

## Values and choices to confirm

- **Invitation lifetime:** 7 days. `CIRCLEUP_GROUP_INVITATION_HOURS` changes it, from 1 to 720 hours.
- **Name and description:** at most 100 and 1,000 characters.
- **Age range tightened later:** the member keeps access to existing records and may settle debts, but
  cannot start new activity or see live locations.
- **Feature switched off:** its records are hidden too. Settling debts, deleting a photo and ending a
  call still work.
- **Suspended group:** it stays in its members' list, so that they can leave it. Opening it is refused.
- **Declining a link** uses it up, for whoever holds it.
- **Preview:** the inviter's name, the group's name and the number of members. `inviter_account_id` is empty.

## Notes for other tracks

- **Event:** `Authorize` allows `EVENT_UPDATE` in a pending or restricted group, because an event may be
  cancelled there. Event must refuse every other change unless `group_status` is `ACTIVE`.
- **Expense:** settlement actions are allowed for former members, with role `UNSPECIFIED` and no
  member list. Expense must check that the debt is the caller's own.
- **All:** a stranger and an unknown group get the same answer, `NOT_A_MEMBER`.

## Known limits

- **Email and phone invitations** return `UNIMPLEMENTED`. They also have a gap in the frozen contract:
  Identity offers Group no way to check whether an address belongs to the caller, so Group cannot
  bind such an invitation to a person.
- **Listing and withdrawing invitations** are not in these tasks. Until they exist, a link can only be
  used, declined or expire.
- **`RemoveMember`** ends the membership, but does not yet tell Location and Call to end active
  sessions. Stored revocation requests are CU-056. Updating, leaving, transferring and closing a group
  are not in these tasks either.
- **Repeated `CreateGroup` calls** create a second group until CU-051 stores idempotency keys.

## Acceptance criteria

### CU-032: models and migration

1. An open group always has exactly one owner, who is a current member of that group. The database
   enforces it at commit.
2. An account has at most one current membership per group. Former memberships stay recorded.
3. The migration upgrades, downgrades and matches the models.

### CU-033: create

1. The group and its owner are created in one transaction, or not at all.
2. The creator needs an active account, a verified contact and the current join age. The region comes
   from Identity, and an unknown region is refused.
3. A group is `PENDING` below the minimum size, `ACTIVE` from it on, and `RESTRICTED` when it falls below again.

### CU-034: list and detail

1. The list has only the caller's current groups, in stable pages.
2. The detail is for current members. Others cannot tell whether the group exists.
3. No answer contains the region.

### CU-035: token

1. A token has 256 random bits. Only its SHA-256 hash is stored, and it is not logged.
2. It is bound to one group, inviter, channel and expiry. An expired token is refused everywhere.

### CU-036: link

1. Only the owner of a group that is not suspended or closed can create a link. The token is returned once.
2. Ownership is checked again in the transaction that stores the invitation.

### CU-037: accept and decline

1. Age and capacity are decided in the transaction that adds the member, also when a rule changes
   at the same moment. The last seat goes to exactly one of several people.
2. A refused person does not use up the link. If Identity is down, nobody joins.
3. The preview names the inviter and no other member.

### CU-038: use once

1. One link admits one person, also with simultaneous requests. One person joins once, also with several links.
2. Joining raises the group's version by one. A repeated request returns the same result and changes nothing.
3. A used link does not let a removed member back in.

### CU-039: members and roles

1. Current members can list the members and their roles.
2. Only the owner removes members. Organization administrators are refused.
3. `AuthorizeProfiles` returns only current and former members of a group the caller belongs to now.

### CU-040: `Authorize`

1. Every cell of the role and state table has a test, for `Authorize` and for `AuthorizeSessions`.
2. Disabled features, tightened ages and inactive accounts are refused from the next decision on.
3. If Identity is down, both fail and nothing is allowed.
4. `AuthorizeSessions` answers 500 sessions well within the 1-second timeout. The test has the real Identity, 500
   organizations and the callers' 1-second limit, and measures elapsed time. On the development machine, with
   the Alpine image and only the development stack running, on 23 December 2026:
   - 25 calls in 5 runs: median 0.33 seconds, 24 of them at most 0.57, the slowest 0.78.
   - The median of each run: 0.56, 0.33, 0.33, 0.26 and 0.37 seconds.
   - Earlier, with four more processors kept busy: 0.60 to 0.89 seconds. So the margin is small on an overloaded
     computer. A call that takes longer fails, and nothing is allowed.
   - Nobody has set a number for "well within". A Debian image would allow the faster compiled protobuf; that
     experiment is paused.
