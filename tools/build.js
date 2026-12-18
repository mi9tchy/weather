#!/usr/bin/env node
/*
 * Packages app/ into dist/<id>_<version>_all.ipk with the webOS CLI and
 * writes a Homebrew Channel style manifest next to it.
 *
 *   npm run build      (runs the compatibility check first)
 *   npm run package    (packaging only)
 *
 * Set BASE_URL to the address the files will be published at (for example a
 * GitHub release download URL) to get absolute links in the manifest, and
 * SOURCE_URL to your source repository.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var cp = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var DIST = path.join(ROOT, 'dist');
var CLI = path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin', 'ares-package.js');

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!fs.existsSync(CLI)) fail('The webOS CLI is missing. Run "npm install" first.');

var info = JSON.parse(fs.readFileSync(path.join(APP, 'appinfo.json'), 'utf8'));
var ipkName = info.id + '_' + info.version + '_all.ipk';

fs.mkdirSync(DIST, { recursive: true });
fs.readdirSync(DIST).forEach(function (f) {
  if (/\.ipk$/.test(f) || /\.manifest\.json$/.test(f)) fs.unlinkSync(path.join(DIST, f));
});

// --no-minify: ship the files exactly as checked by check-compat.js (and
// readable in the TV's Web Inspector); the app is small enough as it is.
var res = cp.spawnSync(process.execPath, [CLI, '--no-minify', '-o', DIST, APP], { stdio: 'inherit' });
if (res.status !== 0) fail('ares-package failed');

var ipkPath = path.join(DIST, ipkName);
if (!fs.existsSync(ipkPath)) fail('Expected ' + ipkName + ' in dist/ but it was not created');

var ipk = fs.readFileSync(ipkPath);
var base = (process.env.BASE_URL || '').replace(/\/?$/, process.env.BASE_URL ? '/' : '');
var iconName = info.id + '.png';
fs.copyFileSync(path.join(APP, info.icon), path.join(DIST, iconName));

var manifest = {
  id: info.id,
  version: info.version,
  type: info.type,
  title: info.title,
  appDescription: info.appDescription,
  iconUri: base + iconName,
  sourceUrl: process.env.SOURCE_URL || undefined,
  rootRequired: false,
  ipkUrl: base + ipkName,
  ipkHash: { sha256: crypto.createHash('sha256').update(ipk).digest('hex') },
  ipkSize: ipk.length
};
var manifestName = info.id + '.manifest.json';
fs.writeFileSync(path.join(DIST, manifestName), JSON.stringify(manifest, null, 2) + '\n');

console.log('\nBuilt dist/' + ipkName + ' (' + Math.round(ipk.length / 1024) + ' KB)');
console.log('Wrote dist/' + manifestName + ' (sha256 ' + manifest.ipkHash.sha256.slice(0, 12) + '…)');
