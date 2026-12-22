#!/usr/bin/env node
// Regenerate the files derived from proto/ with pinned tools.
// Usage: node scripts/contracts/generate.mjs [--check]
process.env.CIRCLEUP_TEST_LIBRARY = '1';
const { runInTestContainer } = await import('../test/run.mjs');
const args = process.argv.slice(2);
process.exit(runInTestContainer(['python', 'scripts/contracts/generate.py', ...args], { writable: !args.includes('--check'), database: false }));
