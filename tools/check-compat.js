#!/usr/bin/env node
/*
 * Compatibility check for webOS 4.x (Chromium 53), the oldest TVs this app
 * supports. Run before packaging:
 *
 *   npm run check
 *
 *  - every app/js file must parse as ES2016 script (no async/await, object
 *    spread, optional chaining, `??`, trailing commas in calls, modules...)
 *  - flags browser APIs and CSS features that Chromium 53 lacks
 *  - validates appinfo.json and its images
 */
'use strict';

var fs = require('fs');
var path = require('path');
var acorn = require('acorn');

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');

var problems = [];
function report(file, line, msg) {
  problems.push(path.relative(ROOT, file).replace(/\\/g, '/') + (line ? ':' + line : '') + '  ' + msg);
}

function lineOf(text, index) { return text.slice(0, index).split('\n').length; }

// Blank out comments and string contents so the API scan does not trip on prose.
function codeOnly(src) {
  var out = '';
  try {
    var last = 0;
    acorn.parse(src, {
      ecmaVersion: 2016,
      sourceType: 'script',
      onComment: function (block, text, start, end) {
        out += src.slice(last, start) + src.slice(start, end).replace(/[^\n]/g, ' ');
        last = end;
      }
    });
    out += src.slice(last);
  } catch (e) {
    return src;
  }
  return out;
}

/* ---------------------------------------------------------------- scripts */

// [pattern, what is missing on Chromium 53]
var JS_DENY = [
  [/\.padStart\(|\.padEnd\(/, 'String#padStart/padEnd (Chrome 57)'],
  [/Object\.(values|entries)\(/, 'Object.values/entries (Chrome 54)'],
  [/Object\.fromEntries\(/, 'Object.fromEntries (Chrome 73)'],
  [/Object\.getOwnPropertyDescriptors\(/, 'Object.getOwnPropertyDescriptors (Chrome 54)'],
  [/\.finally\(/, 'Promise#finally (Chrome 63)'],
  [/\bAbortController\b/, 'AbortController (Chrome 66)'],
  [/\.(append|prepend|before|after|replaceWith)\(/, 'ChildNode/ParentNode append, prepend, before, after, replaceWith (Chrome 54)'],
  [/\.isConnected\b/, 'Node#isConnected (Chrome 54)'],
  [/classList\.replace\(/, 'DOMTokenList#replace (Chrome 61)'],
  [/\.toggleAttribute\(/, 'Element#toggleAttribute (Chrome 69)'],
  [/\.(flat|flatMap)\(/, 'Array#flat/flatMap (Chrome 69)'],
  [/\.(trimStart|trimEnd|matchAll|replaceAll)\(/, 'String#trimStart/trimEnd/matchAll/replaceAll (Chrome 66+)'],
  [/\.at\(/, 'Array#at / String#at (Chrome 92)'],
  [/\bglobalThis\b/, 'globalThis (Chrome 71)'],
  [/\bqueueMicrotask\(/, 'queueMicrotask (Chrome 71)'],
  [/\bstructuredClone\(/, 'structuredClone (Chrome 98)'],
  [/\bResizeObserver\b/, 'ResizeObserver (Chrome 64)'],
  [/\.formatToParts\(/, 'Intl.DateTimeFormat#formatToParts (Chrome 57)'],
  [/Intl\.(RelativeTimeFormat|PluralRules|ListFormat|Segmenter|DisplayNames)\b/, 'newer Intl APIs (Chrome 63+)'],
  [/scrollIntoView\(\s*\{/, 'scrollIntoView options (Chrome 61)'],
  [/\.scrollTo\(|\.scrollBy\(/, 'Element#scrollTo/scrollBy (Chrome 61)'],
  [/\bimport\s*\(/, 'dynamic import() (Chrome 63)'],
  [/\bBigInt\b/, 'BigInt (Chrome 67)']
];

function checkScript(file) {
  var src = fs.readFileSync(file, 'utf8');
  try {
    acorn.parse(src, { ecmaVersion: 2016, sourceType: 'script', allowHashBang: false });
  } catch (e) {
    report(file, e.loc && e.loc.line, 'not valid ES2016 for Chromium 53: ' + e.message.replace(/\s*\(\d+:\d+\)$/, ''));
    return;
  }
  var code = codeOnly(src);
  JS_DENY.forEach(function (rule) {
    var re = new RegExp(rule[0].source, 'g');
    var m;
    while ((m = re.exec(code))) report(file, lineOf(code, m.index), 'uses ' + rule[1]);
  });
}

/* -------------------------------------------------------------------- css */

var CSS_DENY = [
  [/display\s*:\s*(inline-)?grid/, 'CSS grid (Chrome 57)'],
  [/(^|[;{\s])(row-|column-)?gap\s*:/, 'gap (flexbox gap: Chrome 84)'],
  [/(^|[;{\s])inset\s*:/, 'inset (Chrome 87)'],
  [/(?:^|[^-\w])(clamp|min|max)\(/, 'CSS clamp()/min()/max() (Chrome 79)'],
  [/backdrop-filter/, 'backdrop-filter (Chrome 76)'],
  [/:focus-visible|:focus-within/, ':focus-visible / :focus-within (Chrome 60+)'],
  [/:(is|where|has)\(/, ':is() / :where() / :has() (Chrome 88+)'],
  [/#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{4}\b/, '4- or 8-digit hex colour (Chrome 62)'],
  [/position\s*:\s*sticky/, 'position: sticky (Chrome 56)'],
  [/space-evenly/, 'space-evenly (Chrome 60)'],
  [/(^|[;{\s])aspect-ratio\s*:/, 'aspect-ratio (Chrome 88)'],
  [/(^|[;{\s])(translate|rotate|scale)\s*:/, 'individual transform properties (Chrome 104)'],
  [/transform-box/, 'transform-box (Chrome 64)'],
  [/overscroll-behavior/, 'overscroll-behavior (Chrome 63)'],
  [/\benv\(|@container|@layer|color-mix\(/, 'env() / @container / @layer / color-mix()'],
  [/\b(rgba?|hsla?)\([^),]*\s\/\s/, 'space-separated colour syntax (Chrome 65)'],
  [/\d(dvh|svh|lvh|dvw|svw|lvw)\b/, 'dynamic viewport units (Chrome 108)']
];

function checkCss(file) {
  var src = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, function (c) { return c.replace(/[^\n]/g, ' '); });
  CSS_DENY.forEach(function (rule) {
    var re = new RegExp(rule[0].source, 'gm');
    var m;
    while ((m = re.exec(src))) report(file, lineOf(src, m.index), 'uses ' + rule[1]);
  });
}

/* ------------------------------------------------------------------- html */

function checkHtml(file) {
  var src = fs.readFileSync(file, 'utf8');
  [[/type=["']module["']/, 'ES modules (Chrome 61)'], [/\bloading=["']lazy/, 'lazy loading (Chrome 76)'],
    [/<dialog\b/, '<dialog> (Chrome 37 only behind a flag on webOS)']].forEach(function (rule) {
    var m = rule[0].exec(src);
    if (m) report(file, lineOf(src, m.index), 'uses ' + rule[1]);
  });
  var re = /<script[^>]+src=["']([^"']+)["']|<link[^>]+href=["']([^"']+)["']/g;
  var m;
  while ((m = re.exec(src))) {
    var ref = m[1] || m[2];
    if (/^[a-z]+:/i.test(ref)) { report(file, lineOf(src, m.index), 'loads a remote file: ' + ref); continue; }
    if (!fs.existsSync(path.join(path.dirname(file), ref))) report(file, lineOf(src, m.index), 'missing file: ' + ref);
  }
}

/* ---------------------------------------------------------------- appinfo */

function pngSize(file) {
  var b = fs.readFileSync(file);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

function checkAppinfo() {
  var file = path.join(APP, 'appinfo.json');
  var info;
  try {
    info = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    report(file, 0, 'cannot read: ' + e.message);
    return null;
  }
  ['id', 'title', 'type', 'main', 'icon', 'version'].forEach(function (k) {
    if (!info[k]) report(file, 0, 'missing required field "' + k + '"');
  });
  if (info.id && (!/^[a-z0-9][a-z0-9.-]*$/.test(info.id) || /^(com\.palm|com\.webos|com\.lge|com\.palmdts)/.test(info.id))) {
    report(file, 0, 'id must use lowercase a-z, 0-9, "." and "-" and must not start with com.palm, com.webos, com.lge or com.palmdts');
  }
  if (info.version && !/^\d+\.\d+\.\d+$/.test(info.version)) report(file, 0, 'version must look like 1.2.3');
  if (info.type !== 'web') report(file, 0, 'type should be "web"');
  if (info.appDescription && info.appDescription.length > 60) report(file, 0, 'appDescription is longer than 60 characters');
  if (info.main && !fs.existsSync(path.join(APP, info.main))) report(file, 0, 'main file not found: ' + info.main);
  [['icon', 80, 80], ['largeIcon', 130, 130], ['splashBackground', 1920, 1080]].forEach(function (spec) {
    var rel = info[spec[0]];
    if (!rel) return;
    var img = path.join(APP, rel);
    if (!fs.existsSync(img)) { report(file, 0, spec[0] + ' not found: ' + rel + ' (run npm run assets)'); return; }
    var size = pngSize(img);
    if (!size) report(img, 0, 'not a PNG file');
    else if (size[0] !== spec[1] || size[1] !== spec[2]) {
      report(img, 0, 'is ' + size[0] + 'x' + size[1] + ', expected ' + spec[1] + 'x' + spec[2]);
    }
  });
  return info;
}

/* ------------------------------------------------------------------- main */

function walk(dir, ext) {
  var out = [];
  fs.readdirSync(dir).forEach(function (name) {
    var p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) out = out.concat(walk(p, ext));
    else if (path.extname(name) === ext) out.push(p);
  });
  return out;
}

var info = checkAppinfo();
var scripts = walk(APP, '.js');
var styles = walk(APP, '.css');
var pages = walk(APP, '.html');
scripts.forEach(checkScript);
styles.forEach(checkCss);
pages.forEach(checkHtml);

if (problems.length) {
  console.error('webOS 4 compatibility check failed:\n');
  problems.forEach(function (p) { console.error('  ' + p); });
  console.error('\n' + problems.length + ' problem' + (problems.length === 1 ? '' : 's'));
  process.exit(1);
}
console.log('webOS 4 compatibility check passed: ' + scripts.length + ' scripts, ' + styles.length + ' stylesheet' +
  (styles.length === 1 ? '' : 's') + ', ' + pages.length + ' page' + (pages.length === 1 ? '' : 's') +
  (info ? ', ' + info.id + ' ' + info.version : ''));
