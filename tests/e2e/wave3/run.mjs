#!/usr/bin/env node
// The real Group, Location, Media, Expense, Event, Notification and Call together, with disposable PostgreSQL, Redis and storage.
//
// Usage: node tests/e2e/wave3/run.mjs [pytest args]
// Everything has a random name and is removed at the end. The development project is untouched.
process.env.CIRCLEUP_TEST_LIBRARY = '1';
const { runInTestContainer } = await import('../../../scripts/test/run.mjs');
process.exit(runInTestContainer(['python', 'tests/e2e/wave3/run.py', ...process.argv.slice(2)], { extra: ['redis', 'storage'] }));
