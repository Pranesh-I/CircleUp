#!/usr/bin/env node
// Generate the next Alembic revision for one service from its models.
//
// Usage: node scripts/db/new-revision.mjs group-svc "add groups"
//
// The current history is applied to a disposable database, compared with
// src/<package>/models.py, and the difference is written to migrations/versions.
// Review the generated file: autogenerate cannot see renames or data changes.
process.env.CIRCLEUP_TEST_LIBRARY = '1';
const { runInTestContainer } = await import('../test/run.mjs');
const [service, message] = process.argv.slice(2);
if (!/^[a-z]+-svc$/.test(service ?? '') || !message) {
  console.error('usage: node scripts/db/new-revision.mjs <service> "<message>"');
  process.exit(2);
}
process.exit(runInTestContainer(['python', 'scripts/db/new_revision.py', service, message], { writable: true }));
