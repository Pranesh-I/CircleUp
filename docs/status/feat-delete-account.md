# Status: feat/delete-account

Deleting one's own account (OPEN-09, OPEN-18), from `release/v1.0.0` at ba0ef97 (with #56 and #57), built on laptop 2. Status values: OPEN, DONE, BLOCKED. DONE means that the tests
passed on laptop 2. **Nothing here was run with all real services together, and nothing was deployed.**

| Part | Status | What | Evidence |
| --- | --- | --- | --- |
| Identity | DONE | Ends access, erases its own data, collects the reports, asks again daily | `services/identity-svc/tests/test_deletion.py` |
| Group | DONE | Reports once every owned group is passed on or closed | `services/group-svc/tests/test_ownership.py` |
| Expense, Location, Media, Call, Event, Notification | DONE | Erase their part and report it | `tests/test_erasure.py` of each service |
| Web | DONE against the fakes | "Delete account" in the profile | `apps/web/tests/e2e/delete-account.spec.ts` |
| Phone | OPEN | Waits for #52, which changes the profile screen | |
| Sign-in at Cognito | BLOCKED | Needs AWS rights. An operator deletes it by hand | [Identity](../identity.md#not-built) |
| Try with all services | OPEN | With a **new test account** on a separate stack. It cannot be undone, so never with a demo account | |

No shared file was changed: the contract, both events, the queues, the broker rights and the Compose settings already existed.

## How it works

1. `DELETE /v1/me` ends access and erases Identity's own data in one transaction, and sends `AccountDeleted`.
2. Each of the other seven services erases its part and answers with `AccountDataErased`.
3. When Group has answered, Identity sends the event once more. Until then somebody could still have added the person to an expense or an event. Only what the
   others report **after** Group counts.
4. A daily job asks again for missing reports. From 7 days before the 30 days are over it logs an error.
5. The deletion is complete when all seven have reported and the sign-in is gone.

| Service | What stays |
| --- | --- |
| Identity | The account's ID with status `DELETED`, and the ID of the sign-in until that is deleted |
| Group | Old memberships, reports and audit entries, with the account's ID only |
| Expense | Amounts, currency and dates, with a reference that differs in every group. Descriptions the person wrote become "Expense" |
| Event | The events, without their creator |
| Call | The calls, without the person |
| Location, Media, Notification | Nothing |

- **Media reports late:** up to about an hour and a quarter after an upload that was under way, because a transfer that had begun may still arrive.
- **Call waits for LiveKit:** a seat is erased once LiveKit confirms that the person is out.
- **Location:** positions that still wait in Redis are not stored any more. They are gone after 45 minutes at the latest.

## Operator

`python -m identity_svc.operator deletions` lists what is not complete. Delete that user at Cognito, then run
`python -m identity_svc.operator confirm-sign-in-deleted --account <ID>`.

## Before it is merged

- **Migration:** Identity `0006_deletions`. It adds two tables and changes no existing one.
- **Update all eight services together.** An old one does not report, so deletions would stay open until it is updated.
- Expense and Location connect to RabbitMQ for the first time.

## To confirm (Pranesh)

- Old memberships, reports and audit entries keep the account's ID. The rules say so for audit entries only.
- The descriptions of the person's expenses are replaced for everybody in the group.
- Texts by other people that name the person stay, for example the title of an event.

## Known limits

- Backups and legal retention are not covered (OPEN-13, OPEN-16).
- Expense keeps the references for good. The rule allows them only while the group exists or a debt is open; deleting them afterwards is not built.
- The web asks for the word DELETE, not for a new sign-in.

## Checks, 26 December 2026

On laptop 2, with Python 3.13 and a temporary PostgreSQL 16:

- **Server:** the tests of all eight services, the event package, the gateway, the contract and the service start-up. All that can run on a Mac passed.
- **Skipped on laptop 2:** 78 Location tests (need Redis) and 99 Media tests (need the storage emulator). The new erasure tests of both ran, Media's with a
  stand-in for the storage.
- **Failed on laptop 2, not because of this branch:** 33 tests of Media's image decoder. They fail the same way on the release code, because a Mac does not
  support the decoder's memory limit. mypy also reports two errors in Location's `worker.py`, the same on the release code.
- **Web:** `npm run verify` on the merged code: contract, lint, types, unit, build and all browser tests.
- **NOT RUN:** RabbitMQ, Redis, LiveKit, Cognito, the images, the migration on a database with data, a phone. GitHub runs its checks once there is a pull request.
