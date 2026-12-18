#!/usr/bin/env node
/*
 * Renders the launcher icons and the splash screen to PNG, reusing the app's
 * own weather icon art (app/js/icons.js) and gradients (app/index.html).
 *
 *   npm run assets
 *
 * Writes app/assets/icon.png (80x80), largeIcon.png (130x130) and
 * splash.png (1920x1080). Uses resvg, so no browser is needed.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');
var Resvg = require('@resvg/resvg-js').Resvg;

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var OUT = path.join(APP, 'assets');

// Load the app's icon code in a sandbox with just enough of a browser.
function loadIcons() {
  var sandbox = { navigator: { language: 'en-GB' }, console: console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  ['core.js', 'icons.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(APP, 'js', f), 'utf8'), sandbox, { filename: f });
  });
  return sandbox.WX.icons;
}

function appDefs() {
  var html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  var m = /<svg id="svg-defs"[^>]*>\s*<defs>([\s\S]*?)<\/defs>/.exec(html);
  if (!m) throw new Error('svg-defs block not found in app/index.html');
  return m[1];
}

// The weather icon as a nested <svg> placed at x,y with the given size.
// The partly-cloudy art sits a little up and left in its 64x64 box, so it is
// nudged to look centred.
function placedIcon(icons, key, x, y, size) {
  var u = size / 64;
  var svg = icons.svg(key);
  return svg.replace(/^<svg[^>]*>/, '<svg x="' + (x + 1.5 * u).toFixed(2) + '" y="' + (y + 4 * u).toFixed(2) +
    '" width="' + size + '" height="' + size + '" viewBox="0 0 64 64">');
}

function shadowFilter(id, dy, blur, opacity) {
  return '<filter id="' + id + '" x="-30%" y="-30%" width="160%" height="160%">' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="' + blur + '"/>' +
    '<feOffset dy="' + dy + '" result="b"/>' +
    '<feFlood flood-color="#002050" flood-opacity="' + opacity + '"/>' +
    '<feComposite in2="b" operator="in"/>' +
    '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
}

function iconSvg(icons) {
  // Drawn on a 100x100 canvas, then scaled to each icon size.
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    '<defs>' + appDefs() +
    '<linearGradient id="bg" x1="0.25" y1="0" x2="0.75" y2="1">' +
      '<stop offset="0" stop-color="#5db3f5"/><stop offset="0.5" stop-color="#2f7fd6"/><stop offset="1" stop-color="#1b4f9e"/>' +
    '</linearGradient>' +
    '<radialGradient id="hl" cx="0.26" cy="0.18" r="0.6">' +
      '<stop offset="0" stop-color="#fff" stop-opacity="0.32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
    '</radialGradient>' +
    shadowFilter('sh', 1.6, 1.8, 0.35) +
    '</defs>' +
    '<rect width="100" height="100" fill="url(#bg)"/>' +
    '<rect width="100" height="100" fill="url(#hl)"/>' +
    '<g filter="url(#sh)">' + placedIcon(icons, 'partly//', 7, 7, 86) + '</g>' +
    '</svg>';
}

function splashSvg(icons) {
  var cloud = function (cx, cy, rx, ry) {
    return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="url(#cl)"/>';
  };
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">' +
    '<defs>' + appDefs() +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#1d58a4"/><stop offset="0.5" stop-color="#4884c6"/><stop offset="1" stop-color="#93bde6"/>' +
    '</linearGradient>' +
    '<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="1651" cy="65" r="1938">' +
      '<stop offset="0" stop-color="#fff8e2" stop-opacity="0.5"/><stop offset="0.1" stop-color="#fff0cd" stop-opacity="0.18"/>' +
      '<stop offset="0.34" stop-color="#ffecc8" stop-opacity="0"/>' +
    '</radialGradient>' +
    '<radialGradient id="cl" cx="0.5" cy="0.5" r="0.5">' +
      '<stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.14"/>' +
      '<stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
    '</radialGradient>' +
    '<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#000512" stop-opacity="0.25"/><stop offset="0.3" stop-color="#000512" stop-opacity="0"/>' +
      '<stop offset="0.6" stop-color="#000512" stop-opacity="0"/><stop offset="1" stop-color="#000512" stop-opacity="0.4"/>' +
    '</linearGradient>' +
    shadowFilter('sh', 8, 10, 0.3) +
    '</defs>' +
    '<rect width="1920" height="1080" fill="url(#sky)"/>' +
    '<rect width="1920" height="1080" fill="url(#glow)"/>' +
    cloud(270, 330, 450, 210) + cloud(1680, 790, 500, 230) + cloud(960, 20, 440, 180) +
    '<rect width="1920" height="1080" fill="url(#shade)"/>' +
    '<g filter="url(#sh)">' + placedIcon(icons, 'partly//', 810, 320, 300) + '</g>' +
    '<text x="960" y="745" text-anchor="middle" fill="#fff" font-size="84" font-weight="600" ' +
      'font-family="Segoe UI, LG Smart UI, Roboto, Helvetica Neue, Arial, sans-serif" letter-spacing="1">Weather</text>' +
    '</svg>';
}

function render(svg, width, file) {
  var resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'Arial' },
    shapeRendering: 2,
    textRendering: 1
  });
  var png = resvg.render().asPng();
  fs.writeFileSync(file, png);
  var w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  console.log('  ' + path.relative(ROOT, file).replace(/\\/g, '/') + '  ' + w + 'x' + h + '  ' + Math.round(png.length / 1024) + ' KB');
}

function main() {
  var icons = loadIcons();
  fs.mkdirSync(OUT, { recursive: true });
  console.log('Rendering assets');
  var icon = iconSvg(icons);
  render(icon, 80, path.join(OUT, 'icon.png'));
  render(icon, 130, path.join(OUT, 'largeIcon.png'));
  render(splashSvg(icons), 1920, path.join(OUT, 'splash.png'));
}

try {
  main();
} catch (err) {
  console.error(err.stack || err);
  process.exit(1);
}
