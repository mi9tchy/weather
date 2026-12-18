#!/usr/bin/env node
/*
 * Shortcuts for working with a TV in Developer Mode (or rooted with the
 * Homebrew Channel). Register the TV first with "npx ares-setup-device".
 *
 *   npm run tv:install [-- <device>]   install the newest dist/*.ipk
 *   npm run tv:launch  [-- <device>]   start the app
 *   npm run tv:inspect [-- <device>]   open Web Inspector for the running app
 *
 * The device defaults to $TV_DEVICE, or "tv".
 */
'use strict';

var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var BIN = path.join(ROOT, 'node_modules', '@webos-tools', 'cli', 'bin');
var info = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'appinfo.json'), 'utf8'));

var cmd = process.argv[2];
var device = process.argv[3] || process.env.TV_DEVICE || 'tv';

function ares(tool, args) {
  var script = path.join(BIN, tool + '.js');
  if (!fs.existsSync(script)) {
    console.error('The webOS CLI is missing. Run "npm install" first.');
    process.exit(1);
  }
  var res = cp.spawnSync(process.execPath, [script].concat(args), { stdio: 'inherit' });
  process.exit(res.status === null ? 1 : res.status);
}

function newestIpk() {
  var dist = path.join(ROOT, 'dist');
  var list = fs.existsSync(dist) ? fs.readdirSync(dist).filter(function (f) { return /\.ipk$/.test(f); }) : [];
  if (!list.length) {
    console.error('No package in dist/. Run "npm run build" first.');
    process.exit(1);
  }
  list.sort(function (a, b) { return fs.statSync(path.join(dist, b)).mtimeMs - fs.statSync(path.join(dist, a)).mtimeMs; });
  return path.join(dist, list[0]);
}

switch (cmd) {
  case 'install':
    ares('ares-install', ['-d', device, newestIpk()]);
    break;
  case 'launch':
    ares('ares-launch', ['-d', device, info.id]);
    break;
  case 'inspect':
    ares('ares-inspect', ['-d', device, '--app', info.id, '--open']);
    break;
  default:
    console.error('Usage: node tools/tv.js install|launch|inspect [device]');
    process.exit(1);
}
