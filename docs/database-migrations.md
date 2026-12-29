# Database migrations and test databases (CU-015)

Each service owns its migration history in
`services/<service>/src/<package>/migrations`. Only that service's track edits it.
Shared behaviour lives in [circleup-db](../packages/circleup-db).

## Change the schema

1. Edit `services/<service>/src/<package>/models.py`. Every model inherits from `Base`.
2. Generate the next revision (needs Docker; uses a disposable database):

   ```sh
   node scripts/db/new-revision.mjs group-svc "add groups"
   ```

3. The command lists every change it wrote and marks those that lose data. Compare the list and the file with what
   you changed in `models.py`: a change you did not make means that the model or an earlier migration is wrong, so do
   not commit it. Autogenerate cannot see renames (it drops and creates), data changes, triggers or most check
   constraints. Without a difference it writes no file.
4. Run `node scripts/test/run.mjs packages/circleup-db`. It checks that every
   service has one head, upgrades, downgrades to base, upgrades again, and matches
   its models.

If two branches add a revision to the same service, there are two heads and the test
fails. Renumber the later one and correct its `down_revision`.

Revision `0002` adds the `outbox` and `inbox` tables for [domain events](domain-events.md) to
every service.

## Apply migrations

```sh
node scripts/infra/provision-databases.mjs
docker compose -f infra/compose/compose.yaml --profile services build
docker compose -f infra/compose/compose.yaml --profile migrate up
```

The `<service>-migrate` jobs use the service's image, connect as its migrator role
and exit. They are the only containers that receive a migrator password. Runs for the
same schema wait for each other, and DDL gives up after 10 seconds on a blocked
table. The app role can read `alembic_version` but not change it.

## Use the database in a service

```python
from circleup_db import DatabaseSettings, create_engine, session_factory

sessions = session_factory(create_engine(DatabaseSettings.from_env()))
async with sessions.begin() as session:
    ...
```

Compose sets `CIRCLEUP_DB_SSLMODE=verify-full` and `CIRCLEUP_DB_CA_FILE` for every service and migration job
([private data security](private-data-security.md)). The default `prefer` exists only for the disposable test database.

## Test against a real database

Each service's `tests/conftest.py` already enables these fixtures:

| Fixture | Use |
| --- | --- |
| `db_session` | App-role session. Everything is rolled back after the test, even commits |
| `db_engine` | App-role engine for concurrency tests. Commits stay until the session ends |
| `database` | Connection settings for the app and migrator roles |

`node scripts/test/run.mjs services/group-svc` runs one service's tests. Each run
creates its own randomly named database and roles and drops only those. A server that
holds real service databases is refused.

`node scripts/platform/verify-stack.mjs` checks the full path from an empty server.
