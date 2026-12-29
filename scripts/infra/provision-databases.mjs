#!/usr/bin/env node
// CU-014: provision the eight service databases and least-privilege roles.
//
// Idempotent and additive: safe to re-run against the existing CU-008 volume.
// It never drops a database, schema, table or role and never touches data.
//
// Model per service (ADR-003), from infra/postgres/service-databases.json:
//   <db>             owned by the bootstrap admin; CONNECT only for its two roles
//   <schema>         owned by <svc>_migrator (DDL for CU-015 migrations)
//   <svc>_migrator   LOGIN; owns the schema; no CREATEDB/CREATEROLE/SUPERUSER
//   <svc>_app        LOGIN; schema USAGE + DML on tables, sequences, functions
//                    created by the migrator; cannot create, alter or drop objects
// PUBLIC loses CONNECT/TEMP on every database and CREATE/USAGE on `public`.
//
// Passwords: read from infra/compose/secrets/<role>_password.txt and turned
// into salted SCRAM-SHA-256 verifiers here, so plaintext never reaches the
// server, its logs or the SQL stream. Run bootstrap-secrets.mjs first.
//
// Usage: node scripts/infra/provision-databases.mjs [--project <compose project>]
import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const secrets = path.join(root, 'infra/compose/secrets');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'infra/postgres/service-databases.json'), 'utf8'));
const projectIndex = process.argv.indexOf('--project');
const project = projectIndex > 0 ? process.argv[projectIndex + 1] : 'circleup';
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;

export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

function password(role) {
  const file = path.join(secrets, `${role}_password.txt`);
  if (!fs.existsSync(file)) throw new Error(`${role}: password file missing; run node scripts/infra/bootstrap-secrets.mjs`);
  const value = fs.readFileSync(file, 'utf8');
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error(`${role}: password must be 64 lowercase hex bytes without CR/LF/BOM`);
  return value;
}

export function buildSql(entries, limits, verifierFor) {
  const lines = ['\\set ON_ERROR_STOP on', 'SET client_min_messages = warning;'];
  // Service roles may connect only to their own database.
  lines.push('REVOKE CONNECT, TEMPORARY ON DATABASE postgres FROM PUBLIC;');
  lines.push('REVOKE CONNECT, TEMPORARY ON DATABASE template1 FROM PUBLIC;');
  for (const e of entries) {
    for (const name of [e.database, e.schema, e.app_role, e.migrator_role]) assert.match(name, IDENT);
    for (const [role, limit] of [[e.migrator_role, limits.migrator], [e.app_role, limits.app]]) {
      lines.push(
        `DO $do$ BEGIN IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role}; END IF; END $do$;`,
        `ALTER ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT ${Number(limit)} PASSWORD '${verifierFor(role)}';`,
      );
    }
    lines.push(
      `SELECT 'CREATE DATABASE ${e.database} OWNER circleup_admin ENCODING ''UTF8'' TEMPLATE template0' WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_database WHERE datname = '${e.database}') \\gexec`,
      `REVOKE ALL ON DATABASE ${e.database} FROM PUBLIC;`,
      `GRANT CONNECT ON DATABASE ${e.database} TO ${e.migrator_role}, ${e.app_role};`,
      `\\connect ${e.database}`,
      'SET client_min_messages = warning;',
      'REVOKE ALL ON SCHEMA public FROM PUBLIC;',
      `CREATE SCHEMA IF NOT EXISTS ${e.schema} AUTHORIZATION ${e.migrator_role};`,
      `ALTER SCHEMA ${e.schema} OWNER TO ${e.migrator_role};`,
      `REVOKE ALL ON SCHEMA ${e.schema} FROM PUBLIC;`,
      `GRANT USAGE ON SCHEMA ${e.schema} TO ${e.app_role};`,
      // Objects the migrator creates later (CU-015) get runtime DML grants automatically.
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${e.migrator_role} IN SCHEMA ${e.schema} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${e.app_role};`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${e.migrator_role} IN SCHEMA ${e.schema} GRANT USAGE, SELECT ON SEQUENCES TO ${e.app_role};`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${e.migrator_role} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${e.migrator_role} IN SCHEMA ${e.schema} GRANT EXECUTE ON FUNCTIONS TO ${e.app_role};`,
      // Re-apply to objects that already exist, so re-runs converge.
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${e.schema} TO ${e.app_role};`,
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${e.schema} TO ${e.app_role};`,
      `REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA ${e.schema} FROM PUBLIC;`,
      `GRANT EXECUTE ON ALL ROUTINES IN SCHEMA ${e.schema} TO ${e.app_role};`,
      // CU-015: the app may read its migration version but never change it.
      `SELECT 'REVOKE INSERT, UPDATE, DELETE ON ${e.schema}.alembic_version FROM ${e.app_role}' WHERE to_regclass('${e.schema}.alembic_version') IS NOT NULL \\gexec`,
      `ALTER ROLE ${e.app_role} IN DATABASE ${e.database} SET search_path = ${e.schema};`,
      `ALTER ROLE ${e.migrator_role} IN DATABASE ${e.database} SET search_path = ${e.schema};`,
      '\\connect postgres',
    );
  }
  return `${lines.join('\n')}\n`;
}

function main() {
  const sql = buildSql(registry.services, registry.connection_limits, role => scramVerifier(password(role)));
  const compose = ['compose', '-p', project, '-f', path.join(root, 'infra/compose/compose.yaml')];
  // Admin password stays inside the postgres container; SQL arrives on stdin.
  const result = spawnSync('docker', [...compose, 'exec', '-T', 'postgres', 'sh', '-ec',
    'export PGPASSWORD="$(cat /run/secrets/postgres_password)"; '
    + 'exec psql -X -q -h 127.0.0.1 -U circleup_admin -d postgres -v ON_ERROR_STOP=1'],
  { cwd: root, input: sql, encoding: 'utf8', timeout: 120_000 });
  if (result.error || result.status !== 0) {
    // psql errors may quote a statement; statements contain verifiers, never passwords.
    throw new Error(`provisioning failed: ${result.error?.message || result.stderr.trim() || result.stdout.trim()}`);
  }
  for (const e of registry.services) {
    console.log(`PASS: ${e.database}: schema ${e.schema}, roles ${e.migrator_role} (DDL) and ${e.app_role} (DML) converged`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
