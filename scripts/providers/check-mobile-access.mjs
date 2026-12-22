import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const windows = process.platform === 'win32';
const sdk = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME
  || (windows ? path.join(process.env.LOCALAPPDATA || '', 'Android/Sdk') : '');
const executable = name => name + (windows ? '.exe' : '');
const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', executable('java')) : 'java';
const adb = path.join(sdk, 'platform-tools', executable('adb'));
const run = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 15_000, windowsHide: true });
const folders = name => {
  const directory = path.join(sdk, name);
  return fs.existsSync(directory) ? fs.readdirSync(directory).filter(value => fs.statSync(path.join(directory, value)).isDirectory()) : [];
};
const javaResult = run(java, ['-version']);
const adbResult = fs.existsSync(adb) ? run(adb, ['version']) : { status: 1 };
const has = command => run(windows ? 'where.exe' : 'which', [command]).status === 0;
const platforms = folders('platforms');
const buildTools = folders('build-tools');
const licenses = path.join(sdk, 'licenses');
const result = {
  platform: process.platform,
  node: process.version,
  android: {
    sdkPresent: !!sdk && fs.existsSync(sdk),
    adbAvailable: adbResult.status === 0,
    javaAvailable: javaResult.status === 0,
    platforms,
    buildTools,
    licenseFilesPresent: fs.existsSync(licenses) && fs.readdirSync(licenses).length > 0,
    mobileProjectPresent: fs.existsSync(path.join(root, 'apps/mobile/package.json')),
    buildExecuted: false,
  },
  expo: { easCliOnPath: has('eas'), expoCliOnPath: has('expo'), accountAccess: 'NOT VERIFIED' },
  ios: {
    localXcodeAvailable: process.platform === 'darwin' && has('xcodebuild'),
    cloudBuildAccess: 'NOT VERIFIED',
    signingAccess: 'NOT VERIFIED',
    buildExecuted: false,
  },
};
console.log(JSON.stringify(result, null, 2));
if (!result.android.sdkPresent || !result.android.adbAvailable || !result.android.javaAvailable || !platforms.length || !buildTools.length) {
  process.exitCode = 1;
}
