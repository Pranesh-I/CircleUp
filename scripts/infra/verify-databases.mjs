#!/usr/bin/env node
// CU-014: verify service databases and least-privilege roles end to end.
//
// Requires the Compose `postgres` service to be healthy. Provisioning is run
// twice (idempotence), then catalog state is checked as the bootstrap admin
// and every role is exercised over TLS/SCRAM from a disposable, read-only,
// credential-scoped client container on the internal data network. Probe
// objects are removed by the check itself; no database, role or volume is
// dropped, and pre-existing databases are asserted to survive.
//
// Usage: node scripts/infra/verify-databases.mjs [--project <compose project>]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const secrets = path.join(root, 'infra/compose/secrets');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'infra/postgres/service-databases.json'), 'utf8'));
const projectIndex = process.argv.indexOf('--project');
const project = projectIndex > 0 ? process.argv[projectIndex + 1] : 'circleup';
const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml')];
const pass = message => console.log(`PASS: ${message}`);

function docker(args, input) {
  const result = spawnSync('docker', args, { cwd: root, input, encoding: 'utf8', timeout: 300_000 });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || `${result.stdout}${result.stderr}`.trim() || 'docker failed');
  }
  return result.stdout.trim();
}

function admin(sql, database = 'postgres') {
  return docker([...compose, 'exec', '-T', 'postgres', 'sh', '-ec',
    'export PGPASSWORD="$(cat /run/secrets/postgres_password)"; '
    + 'exec psql -X -q -At -F "|" -h 127.0.0.1 -U circleup_admin '
    + `-d ${database} -v ON_ERROR_STOP=1`], sql);
}

function provision() {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/infra/provision-databases.mjs'), '--project', project],
    { cwd: root, encoding: 'utf8', timeout: 300_000 });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout;
}

const model = JSON.parse(docker([...compose, 'config', '--format', 'json']));
assert.equal(model.networks.data_net.internal, true);
const postgresId = docker([...compose, 'ps', '-q', 'postgres']);
assert.ok(postgresId, `postgres is not running in project ${project}`);
assert.equal(JSON.parse(docker(['inspect', postgresId]))[0].State.Health?.Status, 'healthy', 'postgres must be healthy');
const before = admin('SELECT datname FROM pg_database ORDER BY 1;').split('\n');

// --- provisioning is idempotent --------------------------------------------------
provision();
// Drift on existing objects must be repaired by the next run, not only defaults.
const probe = registry.services[0];
const drift = `${probe.schema}.cu014_drift_${randomBytes(4).toString('hex')}`;
let output;
try {
  admin(`CREATE FUNCTION ${drift}() RETURNS int LANGUAGE sql AS 'SELECT 1';
    ALTER FUNCTION ${drift}() OWNER TO ${probe.migrator_role};
    GRANT EXECUTE ON FUNCTION ${drift}() TO PUBLIC;
    REVOKE EXECUTE ON FUNCTION ${drift}() FROM ${probe.app_role};`, probe.database);
  output = provision();
  assert.equal(admin(`SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), ',' ORDER BY a.grantee)
    FROM pg_proc p, aclexplode(p.proacl) a
    WHERE p.oid = '${drift}()'::regprocedure AND a.grantee <> p.proowner;`, probe.database), probe.app_role,
  'function grants on existing objects must converge');
} finally {
  admin(`DROP FUNCTION IF EXISTS ${drift}();`, probe.database);
}
pass('drifted grants on an existing function were repaired');
assert.equal(output.match(/^PASS:/gm)?.length, registry.services.length);
pass('provisioning ran twice without error (idempotent, additive)');

const after = admin('SELECT datname FROM pg_database ORDER BY 1;').split('\n');
for (const name of before) assert.ok(after.includes(name), `pre-existing database ${name} disappeared`);
pass(`pre-existing databases retained: ${before.join(', ')}`);

// --- catalog state as admin ----------------------------------------------------------
const roles = registry.services.flatMap(e => [e.app_role, e.migrator_role]);
const quoted = roles.map(r => `'${r}'`).join(',');
const roleRows = admin(`SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolreplication,
  rolbypassrls, rolcanlogin, rolconnlimit, left(rolpassword, 14)
  FROM pg_authid WHERE rolname IN (${quoted}) ORDER BY 1;`).split('\n').map(r => r.split('|'));
assert.equal(roleRows.length, roles.length, 'every service role exists');
for (const [name, superuser, createdb, createrole, inherit, replication, bypassrls, login, limit, hash] of roleRows) {
  assert.deepEqual([superuser, createdb, createrole, inherit, replication, bypassrls, login],
    ['f', 'f', 'f', 'f', 'f', 'f', 't'], `${name}: role attributes`);
  const expected = name.endsWith('_app') ? registry.connection_limits.app : registry.connection_limits.migrator;
  assert.equal(Number(limit), expected, `${name}: connection limit`);
  assert.equal(hash, 'SCRAM-SHA-256$', `${name}: password stored as SCRAM-SHA-256 verifier`);
}
assert.equal(admin(`SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid IN (m.roleid, m.member)
  WHERE r.rolname IN (${quoted});`), '0', 'service roles have no role memberships');
pass('16 roles: LOGIN only (no superuser/createdb/createrole/replication/bypassrls/inherit), SCRAM verifiers, connection limits, no memberships');

const dbRows = admin(`SELECT datname, pg_get_userbyid(datdba), coalesce(array_to_string(datacl, ','), '')
  FROM pg_database WHERE datname NOT IN ('template0') ORDER BY 1;`).split('\n').map(r => r.split('|'));
for (const [name, owner, acl] of dbRows) {
  assert.ok(!acl.split(',').some(item => item.startsWith('=')), `${name}: PUBLIC must have no database privileges (${acl})`);
  const entry = registry.services.find(e => e.database === name);
  if (!entry) continue;
  assert.equal(owner, 'circleup_admin', `${name}: owner`);
  const grantees = acl.split(',').map(item => item.split('=')[0]).filter(Boolean).sort();
  assert.deepEqual(grantees, ['circleup_admin', entry.app_role, entry.migrator_role].sort(), `${name}: grantees`);
}
assert.deepEqual(registry.services.map(e => e.database).filter(d => !after.includes(d)), [], 'all eight databases exist');
for (const e of registry.services) {
  const schema = docker([...compose, 'exec', '-T', 'postgres', 'sh', '-ec',
    `export PGPASSWORD="$(cat /run/secrets/postgres_password)"; exec psql -X -q -At -F "|" -h 127.0.0.1 -U circleup_admin -d ${e.database} -v ON_ERROR_STOP=1`],
  `SELECT n.nspname, pg_get_userbyid(n.nspowner), has_schema_privilege('${e.app_role}', n.oid, 'CREATE'),
     has_schema_privilege('${e.app_role}', n.oid, 'USAGE'),
     has_schema_privilege('${e.app_role}', 'public', 'USAGE') OR has_schema_privilege('${e.app_role}', 'public', 'CREATE'),
     (SELECT count(*) FROM pg_default_acl d WHERE d.defaclrole = '${e.migrator_role}'::regrole)
   FROM pg_namespace n WHERE n.nspname = '${e.schema}';`);
  assert.equal(schema, `${e.schema}|${e.migrator_role}|f|t|f|4`, `${e.database}: schema ownership, grants and default ACLs`);
}
pass('8 databases: admin-owned, CONNECT only for own two roles, PUBLIC revoked (incl. postgres/template1); schemas migrator-owned; app USAGE only; 4 default ACLs each');

// --- who may connect: runtime/pg_hba.conf, then the grants behind it ----------------------
const rules = admin(`SELECT type, array_to_string(database, ','), array_to_string(user_name, ','), coalesce(address, ''),
  auth_method, coalesce(error, '') FROM pg_hba_file_rules ORDER BY rule_number;`).split('\n');
assert.deepEqual(rules, [
  'local|all|circleup_admin||scram-sha-256|',
  'host|all|all|127.0.0.1|scram-sha-256|',
  'host|all|all|::1|scram-sha-256|',
  ...registry.services.map(e => `hostssl|${e.database}|${e.app_role},${e.migrator_role}|all|scram-sha-256|`),
]);
pass('access rules: network connections need TLS and lead each role only to its own database; the administrator only from inside the container');

// The rules above stop a role before the grants do. From inside the container the grants alone must stop it too.
for (const e of registry.services) {
  const others = ['postgres', 'template1', ...registry.services.map(o => o.database).filter(name => name !== e.database)];
  for (const role of [e.app_role, e.migrator_role]) {
    const denials = docker([...compose, 'exec', '-T', 'postgres', 'sh', '-c',
      `PGPASSWORD="$(cat)"; export PGPASSWORD; for d in ${others.join(' ')}; do psql -X -h 127.0.0.1 -U ${role} -d "$d" -c 'SELECT 1' 2>&1; done; true`],
    fs.readFileSync(path.join(secrets, `${role}_password.txt`), 'utf8'));
    assert.equal(denials.match(/permission denied for database/g)?.length, others.length, `${role}: ${denials}`);
  }
}
pass('grants: no role can connect to another database, also without the access rules');

// --- behaviour over TLS/SCRAM from the data network ------------------------------------
const user = process.getuid ? `${process.getuid()}:${process.getgid()}` : '70:70';
const mounts = roles.flatMap(role => ['--mount',
  `type=bind,source=${path.join(secrets, `${role}_password.txt`)},target=/run/secrets/${role}_password,readonly`]);
const groups = registry.services.map(e => `${e.database}:${e.schema}:${e.app_role}:${e.migrator_role}`);
console.log(docker(['run', '--rm', '--network', `${project}_data_net`, '--user', user,
  '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '-e', 'HOME=/tmp', '--tmpfs', '/tmp:size=1m',
  ...mounts,
  '--mount', `type=bind,source=${path.join(secrets, 'pki/runtime/ca.crt')},target=/run/secrets/ca.crt,readonly`,
  '--mount', `type=bind,source=${path.join(root, 'scripts/infra/check-databases.sh')},target=/checks/check-databases.sh,readonly`,
  '--entrypoint', 'sh', model.services.postgres.image, '/checks/check-databases.sh', ...groups]));
pass('least-privilege behaviour verified for all eight services; probe objects removed');
