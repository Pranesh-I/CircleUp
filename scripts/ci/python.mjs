#!/usr/bin/env node
// Run one Python tool from the pinned test image, repository read-only.
// Usage: node scripts/ci/python.mjs ruff check .
process.env.CIRCLEUP_TEST_LIBRARY = '1';
const { runInTestContainer } = await import('../test/run.mjs');
process.exit(runInTestContainer(['env', 'PYTHONDONTWRITEBYTECODE=1',
  'MYPYPATH=packages/circleup-proto/src:packages/circleup-grpc/src:packages/circleup-db/src:packages/circleup-events/src:gateway/src', ...process.argv.slice(2)], { database: false }));
