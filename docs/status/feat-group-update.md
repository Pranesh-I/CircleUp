# Status: feat/group-update

| Task | Status | Evidence |
| --- | --- | --- |
| CU-121, server part: name, description and colour of a group | DONE in code, **not in the running stack yet** | Whole Group suite on 26 December: 304 passed, 9 min 28 s. New tests: `services/group-svc/tests/test_update_group.py` |

- `UpdateGroup` was in the contract but answered "not implemented". Only the owner may use it, and not in a closed or suspended group.
- Fields that are not sent stay as they are. A repeated equal request changes nothing. A change on top of another one is refused with `STALE_VERSION`.
- A group without a chosen colour has the one that belongs to its ID (FNV-1a, 32 bits, modulo 9). The same nine IDs and colours are a test here and in the web app.
- Migration `0010` only adds a column that may be empty, so that the earlier image should keep working with it. **NOT RUN:** the earlier image on a migrated database. That comes before the stack update.
