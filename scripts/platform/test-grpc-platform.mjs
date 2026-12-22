#!/usr/bin/env node
// CU-012: run only the shared gRPC platform tests. Kept as a shortcut for the
// general runner: node scripts/test/run.mjs packages/circleup-grpc -- <pytest args>
process.argv.splice(2, 0, 'packages/circleup-grpc', '--');
await import('../test/run.mjs');
