/*
 * Weather for LG webOS TV: core helpers.
 *
 * Compatibility: webOS 4.x ships Chromium 53, so every file in this app sticks
 * to ES2015 syntax (no async/await, object spread, optional chaining, `??` or
 * trailing commas in calls) and avoids APIs newer than Chrome 53 (padStart,
 * Object.values/entries, Promise#finally, AbortController, ...).
 * `npm run check` enforces this before packaging.
 */
(function (global) {
  'use strict';

  var WX = global.WX = global.WX || {};

  /* ------------------------------------------------------------------ DOM */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESCAPES[c]; });
  }

  /* --------------------------------------------------------------- values */

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // First argument that is not null/undefined/'' (stand-in for `??`).
  function pick() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v !== null && v !== undefined && v !== '') return v;
    }
    return null;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function titleCase(s) {
    return String(s || '').toLowerCase().replace(/(^|[\s\-(\/])([a-z])/g, function (m, a, b) {
      return a + b.toUpperCase();
    });
  }

  function debounce(fn, ms) {
    var timer = 0;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  /* -------------------------------------------------------------- storage */

  var PREFIX = 'wx.';
  var store = {
    get: function (key, fallback) {
      try {
        var raw = global.localStorage.getItem(PREFIX + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        global.localStorage.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    },
    remove: function (key) {
      try { global.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
    },
    keys: function (prefix) {
      var out = [];
      try {
        for (var i = 0; i < global.localStorage.length; i++) {
          var k = global.localStorage.key(i);
          if (k && k.indexOf(PREFIX + prefix) === 0) out.push(k.slice(PREFIX.length));
        }
      } catch (e) { /* ignore */ }
      return out;
    }
  };

  /* ----------------------------------------------------------------- HTTP */

  function httpError(message, status) {
    var err = new Error(message);
    err.status = status || 0;
    return err;
  }

  // GET a JSON document with a timeout. The BBC feed answers 202 Accepted
  // while it prepares a forecast, so 202s are retried a few times.
  function getJSON(url, opts) {
    opts = opts || {};
    var timeout = opts.timeout || 15000;
    var maxAccepted = opts.acceptedRetries == null ? 6 : opts.acceptedRetries;

    return new Promise(function (resolve, reject) {
      var tries = 0;

      function send() {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = timeout;
        xhr.onload = function () {
          var status = xhr.status;
          if (status === 202 && tries < maxAccepted) {
            tries++;
            setTimeout(send, 600 * tries);
            return;
          }
          if (status >= 200 && status < 300 && status !== 202) {
            var data;
            try {
              data = JSON.parse(xhr.responseText);
            } catch (e) {
              reject(httpError('The server sent an unreadable response', status));
              return;
            }
            resolve(data);
          } else {
            reject(httpError('The server answered ' + status, status));
          }
        };
        xhr.onerror = function () { reject(httpError('No connection to the weather service', 0)); };
        xhr.ontimeout = function () {
          var err = httpError('The weather service took too long to answer', 0);
          err.timeout = true;
          reject(err);
        };
        try {
          xhr.send();
        } catch (e) {
          reject(httpError(e.message || 'Request failed', 0));
        }
      }

      send();
    });
  }

  /* ----------------------------------------------------------------- time */

  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var LANG = String(global.navigator && (navigator.language || navigator.userLanguage) || 'en-GB');
  var US_STYLE = /-US$/i.test(LANG);

  function mkParts(y, mo, d, h, mi) {
    var dateKey = y + '-' + pad2(mo) + '-' + pad2(d);
    return {
      y: y, mo: mo, d: d, h: h, mi: mi,
      dateKey: dateKey,
      hourKey: dateKey + 'T' + pad2(h) + ':00',
      mins: h * 60 + mi
    };
  }

  var zoneFormatters = {};
  function partsInZone(date, tz) {
    try {
      var f = zoneFormatters[tz];
      if (!f) {
        f = zoneFormatters[tz] = new Intl.DateTimeFormat('en-US', {
          timeZone: tz, hour12: false, year: 'numeric', month: '2-digit',
          day: '2-digit', hour: '2-digit', minute: '2-digit'
        });
      }
      var m = /(\d+)\/(\d+)\/(\d+),?\s+(\d+):(\d+)/.exec(f.format(date));
      return m ? mkParts(+m[3], +m[1], +m[2], (+m[4]) % 24, +m[5]) : null;
    } catch (e) {
      return null; // engine without time zone data
    }
  }

  function partsFromOffset(date, offsetMin) {
    var t = new Date(date.getTime() + offsetMin * 60000);
    return mkParts(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes());
  }

  function partsLocal(date) {
    return mkParts(date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes());
  }

  // Current wall-clock time at a place: its IANA zone if the engine knows it,
  // else the UTC offset reported with the forecast, else the TV's own clock.
  function placeNow(place, data) {
    var now = new Date();
    return (place && place.tz && partsInZone(now, place.tz)) ||
      (data && isNum(data.utcOffsetMin) && partsFromOffset(now, data.utcOffsetMin)) ||
      partsLocal(now);
  }

  function parseDateKey(key) {
    var p = String(key || '').split('-');
    var y = +p[0], m = +p[1], d = +p[2];
    return { y: y, m: m, d: d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
  }

  function addDays(dateKey, n) {
    var p = parseDateKey(dateKey);
    var t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }

  function fmtWeekday(key, short) {
    var name = DAY_NAMES[parseDateKey(key).dow] || '';
    return short ? name.slice(0, 3) : name;
  }

  function fmtDayShort(key) {
    var p = parseDateKey(key);
    return US_STYLE ? (MONTH_NAMES[p.m - 1] || '').slice(0, 3) + ' ' + p.d : p.d + ' ' + (MONTH_NAMES[p.m - 1] || '').slice(0, 3);
  }

  function fmtDateLong(key) {
    var p = parseDateKey(key);
    var day = DAY_NAMES[p.dow], month = MONTH_NAMES[p.m - 1];
    return US_STYLE ? day + ', ' + month + ' ' + p.d : day + ' ' + p.d + ' ' + month;
  }

  function fmtDeviceDate(date) {
    var day = DAY_NAMES[date.getDay()].slice(0, 3), month = MONTH_NAMES[date.getMonth()].slice(0, 3);
    return US_STYLE ? day + ', ' + month + ' ' + date.getDate() : day + ' ' + date.getDate() + ' ' + month;
  }

  function fmtHM(h, m, clock24) {
    if (clock24) return pad2(h) + ':' + pad2(m);
    return (h % 12 || 12) + ':' + pad2(m) + (h < 12 ? ' am' : ' pm');
  }

  // 'HH:MM' -> '14:00' or '2 pm'
  function fmtSlot(t, clock24) {
    var h = +String(t).slice(0, 2), m = +String(t).slice(3, 5);
    if (clock24) return pad2(h) + ':' + pad2(m);
    return (h % 12 || 12) + (m ? ':' + pad2(m) : '') + (h < 12 ? ' am' : ' pm');
  }

  function slotMins(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  function fmtClock(date, clock24) { return fmtHM(date.getHours(), date.getMinutes(), clock24); }

  function fmtDuration(mins) {
    if (!isNum(mins) || mins <= 0) return '';
    var h = Math.floor(mins / 60), m = Math.round(mins % 60);
    return h + 'h ' + pad2(m) + 'm';
  }

  /* ---------------------------------------------------------------- units */

  function cToF(c) { return c * 9 / 5 + 32; }

  function tempVal(c, f, unit) {
    if (unit === 'F') {
      if (isNum(f)) return Math.round(f);
      return isNum(c) ? Math.round(cToF(c)) : null;
    }
    return isNum(c) ? Math.round(c) : null;
  }

  function fmtTemp(c, f, unit) {
    var v = tempVal(c, f, unit);
    return v === null ? '–' : v + '°';
  }

  function windVal(mph, kph, unit) {
    var k = isNum(kph) ? kph : (isNum(mph) ? mph * 1.609344 : null);
    var m = isNum(mph) ? mph : (isNum(kph) ? kph / 1.609344 : null);
    if (k === null) return null;
    if (unit === 'kph') return Math.round(k);
    if (unit === 'ms') return Math.round(k / 3.6);
    return Math.round(m);
  }

  var WIND_LABEL = { mph: 'mph', kph: 'km/h', ms: 'm/s' };

  var COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  var COMPASS_NAMES = ['north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east',
    'south-east', 'south-south-east', 'south', 'south-south-west', 'south-west', 'west-south-west', 'west',
    'west-north-west', 'north-west', 'north-north-west'];

  function degToCompass(deg) {
    if (!isNum(deg)) return null;
    return COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  }
  function compassToDeg(c) {
    var i = COMPASS.indexOf(String(c || '').toUpperCase());
    return i < 0 ? null : i * 22.5;
  }
  function compassName(c) {
    var i = COMPASS.indexOf(String(c || '').toUpperCase());
    return i < 0 ? '' : COMPASS_NAMES[i];
  }

  function windPhrase(mph) {
    if (!isNum(mph)) return '';
    if (mph < 1) return 'calm';
    if (mph < 8) return 'light winds';
    if (mph < 13) return 'a gentle breeze';
    if (mph < 19) return 'a moderate breeze';
    if (mph < 25) return 'a fresh breeze';
    if (mph < 32) return 'a strong breeze';
    if (mph < 39) return 'near gale force winds';
    if (mph < 47) return 'gales';
    return 'severe gales';
  }

  function visibilityText(metres) {
    if (!isNum(metres)) return null;
    if (metres < 1000) return 'Very Poor';
    if (metres < 4000) return 'Poor';
    if (metres < 10000) return 'Moderate';
    if (metres < 20000) return 'Good';
    if (metres < 40000) return 'Very Good';
    return 'Excellent';
  }

  function uvBand(uv) {
    if (!isNum(uv)) return null;
    if (uv < 3) return 'Low';
    if (uv < 6) return 'Moderate';
    if (uv < 8) return 'High';
    if (uv < 11) return 'Very High';
    return 'Extreme';
  }

  var BAND_COLORS = { low: '#63d67b', moderate: '#f3d250', medium: '#f3d250', high: '#f59a3e', 'very high': '#ea5440', extreme: '#b25be0' };
  function bandColor(text) {
    return BAND_COLORS[String(text || '').toLowerCase()] || 'rgba(255,255,255,.5)';
  }

  // Colour ramp used for the 10-day temperature bars (°C in, CSS colour out).
  var TEMP_STOPS = [
    [-15, [158, 176, 255]], [-5, [122, 186, 255]], [2, [104, 204, 247]], [8, [118, 222, 200]],
    [14, [186, 230, 112]], [19, [255, 214, 92]], [24, [255, 168, 78]], [29, [255, 118, 82]], [35, [244, 72, 96]]
  ];
  function tempColor(c) {
    if (!isNum(c)) return 'rgb(200,210,225)';
    if (c <= TEMP_STOPS[0][0]) return 'rgb(' + TEMP_STOPS[0][1].join(',') + ')';
    for (var i = 1; i < TEMP_STOPS.length; i++) {
      var hi = TEMP_STOPS[i];
      if (c <= hi[0]) {
        var lo = TEMP_STOPS[i - 1];
        var t = (c - lo[0]) / (hi[0] - lo[0]);
        var rgb = [0, 1, 2].map(function (k) { return Math.round(lo[1][k] + (hi[1][k] - lo[1][k]) * t); });
        return 'rgb(' + rgb.join(',') + ')';
      }
    }
    return 'rgb(' + TEMP_STOPS[TEMP_STOPS.length - 1][1].join(',') + ')';
  }

  /* ---------------------------------------------------------------- toast */

  var toastTimer = 0;
  function toast(message, ms) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2800);
  }

  WX.util = {
    $: $, $$: $$, esc: esc, isNum: isNum, pick: pick, clamp: clamp, pad2: pad2,
    titleCase: titleCase, debounce: debounce, store: store, getJSON: getJSON,
    LANG: LANG, US_STYLE: US_STYLE,
    placeNow: placeNow, parseDateKey: parseDateKey, addDays: addDays,
    fmtWeekday: fmtWeekday, fmtDayShort: fmtDayShort, fmtDateLong: fmtDateLong, fmtDeviceDate: fmtDeviceDate,
    fmtHM: fmtHM, fmtSlot: fmtSlot, slotMins: slotMins, fmtClock: fmtClock, fmtDuration: fmtDuration,
    cToF: cToF, tempVal: tempVal, fmtTemp: fmtTemp, windVal: windVal, WIND_LABEL: WIND_LABEL,
    degToCompass: degToCompass, compassToDeg: compassToDeg, compassName: compassName,
    windPhrase: windPhrase, visibilityText: visibilityText, uvBand: uvBand, bandColor: bandColor,
    tempColor: tempColor, toast: toast
  };
})(window);
