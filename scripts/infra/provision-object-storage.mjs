#!/usr/bin/env node
// Create the private media bucket and Media's scoped account in the running object storage.
//
// Idempotent: safe to repeat on an existing volume. It deletes no object and no bucket, and it applies a
// changed password or policy. Run bootstrap-secrets.mjs first.
//
// Usage: node scripts/infra/provision-object-storage.mjs [--project <compose project>]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setUp } from './object-storage.mjs';

const index = process.argv.indexOf('--project');
const project = index > 0 ? process.argv[index + 1] : 'circleup';
const secret = name => path.join(fileURLToPath(new URL('../../', import.meta.url)), 'infra/compose/secrets', name);
console.log(setUp(`${project}_storage_net`, {
  'ca.crt': secret('pki/runtime/ca.crt'),
  object_storage_password: secret('object_storage_password.txt'),
  media_svc_storage_password: secret('media_svc_storage_password.txt'),
}));
