# Service databases and least-privilege roles (CU-014)

[ADR-003](adr/README.md) gives each domain service one logical PostgreSQL
database and a restricted role, initially on the shared CU-008 server. CU-014
provisions all eight. There is no cross-service SQL and no shared ORM session.

## Model

The source of truth is
[infra/postgres/service-databases.json](../infra/postgres/service-databases.json).

| Service | Database | Schema | Migration role (DDL) | Runtime role (DML) |
| --- | --- | --- | --- | --- |
| identity-svc | `identity_db` | `identity_svc` | `identity_svc_migrator` | `identity_svc_app` |
| group-svc | `group_db` | `group_svc` | `group_svc_migrator` | `group_svc_app` |
| expense-svc | `expense_db` | `expense_svc` | `expense_svc_migrator` | `expense_svc_app` |
| location-svc | `location_db` | `location_svc` | `location_svc_migrator` | `location_svc_app` |
| media-svc | `media_db` | `media_svc` | `media_svc_migrator` | `media_svc_app` |
| call-svc | `call_db` | `call_svc` | `call_svc_migrator` | `call_svc_app` |
| event-svc | `event_db` | `event_svc` | `event_svc_migrator` | `event_svc_app` |
| notification-svc | `notification_db` | `notification_svc` | `notification_svc_migrator` | `notification_svc_app` |

Each object has deliberately limited privileges:

- **Database.** Owned by the bootstrap admin (`circleup_admin`), so neither
  service role can drop it or change its settings. `PUBLIC` loses `CONNECT` and
  `TEMPORARY`. Only the service's own two roles get `CONNECT`.
- **Schema.** Owned by the migrator, which is where CU-015's Alembic
  migrations create tables. `PUBLIC` has no access to it, and `public` loses
  all `PUBLIC` privileges.
- **Migrator.** `LOGIN` only, with `NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS`. It can run DDL only inside its own
  schema, and has a connection limit of 2.
- **App (runtime).** The same `LOGIN`-only attributes. It has `USAGE` on the
  schema. Default privileges give it `SELECT, INSERT, UPDATE, DELETE` on
  tables, `USAGE, SELECT` on sequences, and `EXECUTE` on functions that the
  migrator creates. Function `EXECUTE` is revoked from `PUBLIC`. The app
  cannot create, alter, drop or truncate objects, cannot create schemas, and
  cannot create temp tables. Its connection limit is 8.
- **Isolation.** Neither role can connect to another service's database, to
  `postgres` or to `template1`. Neither belongs to any other role.
- **`search_path`.** Each role's `search_path` is pinned to its own schema in
  its own database.
- **Connection limits.** 8 x (8 + 2) = 80 connections, which leaves headroom
  under the default `max_connections` of 100.

## Credentials

`node scripts/infra/bootstrap-secrets.mjs` generates one password per role in
the ignored `infra/compose/secrets/<role>_password.txt`. Each password is 64
lowercase hex bytes, created with exclusive file creation and never printed.
Existing files are validated, not rotated.

The provisioner turns each password into a salted **SCRAM-SHA-256 verifier on
the host**. The SQL sent to PostgreSQL contains only verifiers, so the plaintext
never reaches the server, its logs or an error message.

In Compose (`services` profile), each domain service mounts only its own
**app-role** password, as `/run/secrets/db_password`. It joins `data_net` and
receives these settings:

| Variable | Example |
| --- | --- |
| `CIRCLEUP_DB_HOST` / `CIRCLEUP_DB_PORT` | `postgres` / `5432` |
| `CIRCLEUP_DB_NAME` | `group_db` |
| `CIRCLEUP_DB_USER` | `group_svc_app` |
| `CIRCLEUP_DB_SCHEMA` | `group_svc` |
| `CIRCLEUP_DB_PASSWORD_FILE` | `/run/secrets/db_password` |
| `CIRCLEUP_DB_SSLMODE` / `CIRCLEUP_DB_CA_FILE` | `verify-full` / `/run/secrets/ca.crt` |

Migrator passwords are never mounted into service containers. The migration
job that uses them belongs to CU-015.

Since CU-053 PostgreSQL accepts network connections only over TLS, and each role
only to its own database. The administrator can sign in only from inside the
container. See [private data security](private-data-security.md).

## Provision

The PostgreSQL service must be running and healthy.

```powershell
node scripts/infra/bootstrap-secrets.mjs      # generates missing role passwords; preserves existing ones
node scripts/infra/provision-databases.mjs    # idempotent and additive
```

The provisioner is idempotent and additive:

- It never drops a database, schema, table, role or volume, and never touches
  data.
- Re-running it re-applies grants on existing tables, sequences and functions,
  which repairs drift. The app keeps read-only access to `alembic_version`.
- Each run re-applies every password from its secret file, with a new salt.

It does not rely on `docker-entrypoint-initdb.d`, because that runs only on an
empty volume and the CU-008 volume already exists.

To rotate a password, replace its secret file with a new 64-hex value, re-run
the provisioner, then restart the affected service.

## Verify

```powershell
node scripts/infra/verify-databases.mjs
```

The verifier:

1. Runs provisioning twice, to prove it is idempotent.
2. Asserts that no pre-existing database disappeared.
3. Checks the catalog as admin: role attributes, SCRAM verifiers, connection
   limits, no memberships, database owners and ACLs (no `PUBLIC`, only the
   database's own two roles), schema owners, and default ACLs.
4. Runs [check-databases.sh](../scripts/infra/check-databases.sh) in a
   disposable client on `data_net`. The client is read-only, has all
   capabilities dropped, and mounts only the role password files. For every
   service it checks over TCP with SCRAM:
   - the migrator can create a table, sequence and function;
   - the app can run DML and call the function through default privileges;
   - the app is denied CREATE (in its own schema and in `public`), DROP,
     ALTER, TRUNCATE, CREATE SCHEMA and TEMP;
   - the migrator is denied CREATE DATABASE, CREATE ROLE, CREATE SCHEMA and
     reading `pg_authid`;
   - both roles are refused connections to all nine other databases;
   - wrong passwords are rejected.

   The probe objects use random names and are dropped at the end.

CI runs the same flow on a fresh PostgreSQL in the `database-provisioning` job
of [ci-database.yml](../.github/workflows/ci-database.yml). The static checks
in [test_database_registry.py](../packages/circleup-grpc/tests/test_database_registry.py)
cover the registry against the ADR, identifiers, connection capacity, Compose
wiring and a provisioner that never drops anything.
