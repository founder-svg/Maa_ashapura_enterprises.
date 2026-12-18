/**
 * Windows desktop build pipeline:
 *  1. package the Electron app directory with electron-builder (--dir, no NSIS)
 *  2. create a Squirrel-based Setup.exe with desktop/Start Menu shortcuts
 *
 * Usage: node scripts/build-desktop.cjs
 * If npm blocks electron-winstaller's install script, run:
 *   npm install-scripts approve electron-winstaller
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createWindowsInstaller } = require('electron-winstaller');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'installer');
const unpacked = path.join(outDir, 'win-unpacked');
const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
delete env.ELECTRON_RUN_AS_NODE;

const build = spawnSync('npx', ['electron-builder', '--win', '--x64', '--dir'], {
  cwd: root, stdio: 'inherit', shell: true, env
});
if (build.status !== 0) process.exit(build.status ?? 1);

fs.copyFileSync(path.join(root, 'LICENSE'), path.join(unpacked, 'LICENSE'));

createWindowsInstaller({
  appDirectory: unpacked,
  outputDirectory: outDir,
  exe: 'Maa Ashapura CRM.exe',
  setupExe: 'Maa-Ashapura-CRM-Setup.exe',
  appVersion: require('../package.json').version,
  description: 'Maa Ashapura Enterprise LPG CRM',
  authors: 'WixFox Digital Solutions',
  iconFile: path.join(root, 'build', 'icon.ico'),
  setupIcon: path.join(root, 'build', 'icon.ico'),
  noMsi: true,
  noDelta: true
}).then(() => {
  console.log('DESKTOP_BUILD_OK', path.join(outDir, 'Maa-Ashapura-CRM-Setup.exe'));
}).catch((e) => {
  console.error('DESKTOP_BUILD_FAILED', e.message);
  process.exit(1);
});
