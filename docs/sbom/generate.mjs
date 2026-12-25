#!/usr/bin/env node
// Write docs/sbom/circleup.cdx.json (CycloneDX 1.6) from the lock files and pinned images. No network, no Docker.
//
// Usage: node docs/sbom/generate.mjs           write the file and print the numbers for README.md
//        node docs/sbom/generate.mjs --check   fail if the file no longer matches the lock files
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'docs/sbom/circleup.cdx.json');
const inputs = new Map();
const exists = file => fs.existsSync(path.join(root, file));
const read = file => {
  if (!inputs.has(file)) inputs.set(file, fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n'));
  return inputs.get(file);
};
const list = (folder, pattern) => fs.readdirSync(path.join(root, folder)).filter(name => pattern.test(name)).sort().map(name => `${folder}/${name}`);

const components = new Map(); // by bom-ref
const units = new Map(); // deployable unit or tool set -> { shipped, refs }
const unit = (name, shipped) => units.get(name) ?? units.set(name, { shipped, refs: new Set() }).get(name);

function add(unitName, component, shipped = units.get(unitName).shipped) {
  const ref = component.purl ?? component['bom-ref'];
  const known = components.get(ref) ?? { 'bom-ref': ref, ...component, shipped: false };
  known.shipped ||= shipped;
  components.set(ref, known);
  units.get(unitName).refs.add(ref);
}

function python(unitName, lock) {
  for (const [, name, version] of read(lock).matchAll(/^([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?==([^\s;\\]+)/gm)) {
    const normal = name.toLowerCase().replace(/[-_.]+/g, '-');
    add(unitName, { type: 'library', name: normal, version, purl: `pkg:pypi/${normal}@${version}` });
  }
}

function npm(app) {
  for (const [place, entry] of Object.entries(JSON.parse(read(`apps/${app}/package-lock.json`)).packages)) {
    if (!place || entry.link) continue;
    const name = entry.name ?? place.slice(place.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const component = { type: 'library', name, version: entry.version, purl: `pkg:npm/${name.replace('@', '%40')}@${entry.version}` };
    if (entry.integrity?.startsWith('sha512-')) {
      component.hashes = [{ alg: 'SHA-512', content: Buffer.from(entry.integrity.slice(7).split(' ')[0], 'base64').toString('hex') }];
    }
    // As declared by the package. An expression ("MIT OR Apache-2.0") and a single name are written differently.
    if (entry.license) component.licenses = [/ (OR|AND|WITH) /.test(entry.license) ? { expression: entry.license } : { license: { name: entry.license } }];
    const tool = Boolean(entry.dev || entry.devOptional);
    add(tool ? `${app}-tools` : app, component, !tool);
  }
}

function image(unitName, reference) {
  const [, name, tag, digest] = reference.match(/^([^:@\s]+)(?::([^@\s]+))?(?:@(sha256:[0-9a-f]{64}))?$/);
  const component = { type: 'container', name, version: tag ?? digest, 'bom-ref': reference };
  if (digest) component.hashes = [{ alg: 'SHA-256', content: digest.slice(7) }];
  else component.properties = [{ name: 'circleup:warning', value: 'not pinned by digest' }];
  add(unitName, component);
}

const from = file => [...read(file).matchAll(/^FROM (\S*[:/@]\S+)/gm)].map(match => match[1]);
const lock = folder => `${folder}/requirements.lock.txt`;

for (const service of list('services', /-svc$/)) {
  const name = path.basename(service);
  unit(name, true);
  for (const file of ['packages/circleup-grpc', 'packages/circleup-db', 'packages/circleup-events', service].map(lock)) python(name, file);
  for (const reference of from(`${service}/Dockerfile`)) image(name, reference);
}
unit('api-gateway', true);
for (const file of ['packages/circleup-grpc', 'gateway'].map(lock)) python('api-gateway', file);
for (const reference of from('gateway/Dockerfile')) image('api-gateway', reference);

for (const app of ['web', 'admin', 'mobile'].filter(name => exists(`apps/${name}/package-lock.json`))) {
  unit(app, true);
  unit(`${app}-tools`, false);
  npm(app);
  if (exists(`apps/${app}/src/app/fonts/atkinson-hyperlegible-next.woff2`)) {
    add(app, { type: 'file', name: 'Atkinson Hyperlegible Next', 'bom-ref': 'font:atkinson-hyperlegible-next', licenses: [{ license: { id: 'OFL-1.1' } }] });
  }
}

unit('livekit', true);
const livekit = read('infra/livekit/Dockerfile');
const commit = livekit.match(/^ARG COMMIT=([0-9a-f]{40})$/m)[1];
add('livekit', { type: 'application', name: 'livekit-server', version: livekit.match(/^# LiveKit (v\S+)/)[1], purl: `pkg:github/livekit/livekit@${commit}`, licenses: [{ license: { id: 'Apache-2.0' } }] });
for (const [, name, version] of livekit.matchAll(/go get (\S+)@(v\S+)/g)) add('livekit', { type: 'library', name, version, purl: `pkg:golang/${name}@${version}` });
unit('livekit-build', false);
for (const reference of from('infra/livekit/Dockerfile')) image(/^golang/.test(reference) ? 'livekit-build' : 'livekit', reference);

unit('infrastructure', true);
for (const file of list('infra/compose', /\.yaml$/)) {
  for (const [, reference] of read(file).matchAll(/^\s+image: (\S+)/gm)) {
    if (!reference.startsWith('circleup')) image(file.endsWith('mtls-test.yaml') ? (unit('tests', false), 'tests') : 'infrastructure', reference);
  }
}

unit('tests', false);
unit('developer-tools', false);
python('developer-tools', 'requirements-dev.lock.txt');
for (const folder of ['scripts/providers', 'scripts/infra/object-storage']) python('developer-tools', lock(folder));
for (const reference of Object.values(JSON.parse(read('scripts/ci/tools.json')))) image('developer-tools', reference);
for (const reference of ['scripts/infra/object-storage/Dockerfile', 'scripts/test/Dockerfile'].flatMap(from)) image('developer-tools', reference);
for (const reference of from('tests/e2e/mvp/Dockerfile')) image('tests', reference);
for (const file of list('.github/workflows', /\.ya?ml$/)) {
  for (const [, name, version] of read(file).matchAll(/uses:\s*([\w.-]+\/[\w./-]+)@(\S+)/g)) add('developer-tools', { type: 'application', name, version, purl: `pkg:github/${name}@${version}` });
}

const digest = crypto.createHash('sha256');
for (const [file, text] of [...inputs].sort(([a], [b]) => (a < b ? -1 : 1))) digest.update(`${file}\0${text}\0`);
const sorted = [...components.values()].sort((a, b) => (a['bom-ref'] < b['bom-ref'] ? -1 : 1));
const bom = {
  $schema: 'http://cyclonedx.org/schema/bom-1.6.schema.json',
  bomFormat: 'CycloneDX',
  specVersion: '1.6',
  version: 1,
  metadata: {
    lifecycles: [{ phase: 'pre-build' }],
    component: { type: 'application', name: 'circleup', 'bom-ref': 'circleup' },
    properties: [{ name: 'circleup:inputs-sha256', value: digest.digest('hex') }],
  },
  components: [
    ...[...units].map(([name, { shipped }]) => ({ type: 'application', name, 'bom-ref': `unit:${name}`, scope: shipped ? 'required' : 'excluded' })),
    ...sorted.map(({ shipped, ...component }) => ({ ...component, scope: shipped ? 'required' : 'excluded' })),
  ],
  dependencies: [
    { ref: 'circleup', dependsOn: [...units.keys()].map(name => `unit:${name}`) },
    ...[...units].map(([name, { refs }]) => ({ ref: `unit:${name}`, dependsOn: [...refs].sort() })),
  ],
  compositions: [{ aggregate: 'incomplete', assemblies: ['circleup'] }],
};
const text = `${JSON.stringify(bom, null, 1)}\n`;

if (process.argv.includes('--check')) {
  if (!exists('docs/sbom/circleup.cdx.json') || fs.readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('FAIL: docs/sbom/circleup.cdx.json does not match the lock files. Run node docs/sbom/generate.mjs');
    process.exit(1);
  }
  console.log('PASS: the SBOM matches the lock files');
} else {
  fs.writeFileSync(output, text);
  for (const [name, { shipped, refs }] of units) console.log(`${name} | ${shipped ? 'shipped' : 'tools'} | ${refs.size}`);
  const count = test => sorted.filter(test).length;
  console.log(`components ${sorted.length}, shipped ${count(c => c.shipped)}, tools ${count(c => !c.shipped)}`);
  for (const kind of ['pkg:pypi', 'pkg:npm']) console.log(kind, 'shipped', count(c => c.shipped && c.purl?.startsWith(kind)), 'tools', count(c => !c.shipped && c.purl?.startsWith(kind)));
  const licences = {};
  for (const c of sorted.filter(c => c.shipped && c.purl?.startsWith('pkg:npm'))) {
    const licence = c.licenses?.[0].expression ?? c.licenses?.[0].license.name ?? 'none declared';
    (licences[licence] ??= []).push(`${c.name}@${c.version}`);
  }
  for (const [licence, names] of Object.entries(licences)) console.log(licence, names.length, names.length < 26 && !/^(MIT|ISC|BSD-\d-Clause|Apache-2\.0)$/.test(licence) ? names.join(' ') : '');
  const versions = {};
  for (const c of sorted.filter(c => c.shipped && c.purl?.startsWith('pkg:pypi'))) (versions[c.name] ??= []).push(c.version);
  console.log('Python packages shipped in several versions:', Object.entries(versions).filter(([, v]) => v.length > 1).map(([n, v]) => `${n} ${v.join(', ')}`).join('; ') || 'none');
  console.log('images without a digest:', sorted.filter(c => c.properties).map(c => c['bom-ref']).join(', ') || 'none');
}
