// Runs the Python tools of scripts/infra/object-storage/ in their own image, inside the storage network.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = path.join(root, 'scripts/infra/object-storage');

function docker(args, input) {
  const result = spawnSync('docker', args, { cwd: root, input, encoding: 'utf8', timeout: 300_000 });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || `${result.stdout}${result.stderr}`.trim());
  return result.stdout.trim();
}

/** Build the tool image if this lock file has none yet. */
export function toolImage() {
  const recipe = ['Dockerfile', 'requirements.lock.txt'].map(file => fs.readFileSync(path.join(folder, file)));
  const image = `circleup/storage-tools:${createHash('sha256').update(Buffer.concat(recipe)).digest('hex').slice(0, 12)}`;
  if (spawnSync('docker', ['image', 'inspect', image]).status !== 0) docker(['build', '-q', '-t', image, folder]);
  return image;
}

/**
 * Run one tool script. `files` maps names in /run/secrets to files on this computer.
 * Secrets are mounted files, never arguments or environment.
 */
export function runTool(script, { network, files, args = [], env = {} }) {
  const mount = (source, target) => ['--mount', `type=bind,source=${source},target=${target},readonly`];
  const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];
  return docker(['run', '--rm', '--network', network, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', ...user,
    ...Object.entries({ STORAGE_ENDPOINT: 'object-storage:9000', PYTHONDONTWRITEBYTECODE: '1', ...env }).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    ...mount(path.join(folder, script), `/${script}`), ...mount(path.join(root, 'infra/object-storage/media-policy.json'), '/policy.json'),
    ...Object.entries(files).flatMap(([name, file]) => mount(file, `/run/secrets/${name}`)),
    toolImage(), 'python', `/${script}`, ...args]);
}

export const setUp = (network, files) => runTool('setup.py', { network, files });
