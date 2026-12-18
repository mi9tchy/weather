#!/usr/bin/env node
/*
 * Tiny static server for trying the app in a desktop browser:
 *
 *   npm run serve          then open http://localhost:5173
 *
 * Use a 1920x1080 window (or the browser's device toolbar). Arrow keys, Enter
 * and Backspace/Escape stand in for the remote; R, G, Y and B act as the
 * coloured buttons, I as INFO (settings) and Page Up/Down as CH +/-.
 * PORT and HOST can be set in the environment.
 */
'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(__dirname, '..', 'app');
var PORT = +process.env.PORT || 5173;
var HOST = process.env.HOST || '127.0.0.1';

var TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

http.createServer(function (req, res) {
  var urlPath;
  try {
    urlPath = decodeURIComponent(req.url.split('?')[0]);
  } catch (e) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (urlPath === '/') urlPath = '/index.html';
  var file = path.normalize(path.join(ROOT, urlPath));
  if (file.indexOf(ROOT + path.sep) !== 0) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(file, function (err, body) {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(body);
  });
}).listen(PORT, HOST, function () {
  console.log('Serving app/ at http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT);
});
