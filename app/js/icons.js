/*
 * Weather icons: condition classification and SVG drawing.
 *
 * An icon key is "sky/precip/flags":
 *   sky    clear | partly | cloudy | overcast | fog | haze | wind
 *   precip '' | drizzle | rain | heavy | sleet | hail | snow | heavysnow
 *   flags  n = night, t = thunder
 * Icons use gradients defined once in index.html (#svg-defs).
 */
(function (WX) {
  'use strict';

  /* ------------------------------------------------------ classification */

  // BBC (Met Office style) weather type codes.
  var BBC = {
    0: 'clear//n', 1: 'clear//', 2: 'partly//n', 3: 'partly//', 4: 'haze//', 5: 'fog//', 6: 'fog//',
    7: 'cloudy//', 8: 'overcast//',
    9: 'partly/rain/n', 10: 'partly/rain/', 11: 'cloudy/drizzle/', 12: 'cloudy/rain/',
    13: 'partly/heavy/n', 14: 'partly/heavy/', 15: 'overcast/heavy/',
    16: 'partly/sleet/n', 17: 'partly/sleet/', 18: 'cloudy/sleet/',
    19: 'partly/hail/n', 20: 'partly/hail/', 21: 'cloudy/hail/',
    22: 'partly/snow/n', 23: 'partly/snow/', 24: 'cloudy/snow/',
    25: 'partly/heavysnow/n', 26: 'partly/heavysnow/', 27: 'overcast/heavysnow/',
    28: 'partly/rain/nt', 29: 'partly/rain/t', 30: 'overcast/heavy/t', 31: 'overcast/heavy/t', 32: 'haze//'
  };

  // WMO codes used by Open-Meteo: [sky, precip, day text, night text, flags]
  var WMO = {
    0: ['clear', '', 'Sunny', 'Clear Sky'],
    1: ['partly', '', 'Mostly Sunny', 'Mostly Clear'],
    2: ['partly', '', 'Partly Cloudy'],
    3: ['overcast', '', 'Thick Cloud'],
    45: ['fog', '', 'Fog'], 48: ['fog', '', 'Freezing Fog'],
    51: ['cloudy', 'drizzle', 'Light Drizzle'], 53: ['cloudy', 'drizzle', 'Drizzle'], 55: ['cloudy', 'drizzle', 'Heavy Drizzle'],
    56: ['cloudy', 'sleet', 'Freezing Drizzle'], 57: ['cloudy', 'sleet', 'Freezing Drizzle'],
    61: ['cloudy', 'rain', 'Light Rain'], 63: ['cloudy', 'rain', 'Rain'], 65: ['overcast', 'heavy', 'Heavy Rain'],
    66: ['cloudy', 'sleet', 'Freezing Rain'], 67: ['overcast', 'sleet', 'Freezing Rain'],
    71: ['cloudy', 'snow', 'Light Snow'], 73: ['cloudy', 'snow', 'Snow'], 75: ['overcast', 'heavysnow', 'Heavy Snow'],
    77: ['cloudy', 'snow', 'Snow Grains'],
    80: ['partly', 'rain', 'Light Showers'], 81: ['partly', 'rain', 'Showers'], 82: ['partly', 'heavy', 'Heavy Showers'],
    85: ['partly', 'snow', 'Snow Showers'], 86: ['partly', 'heavysnow', 'Heavy Snow Showers'],
    95: ['overcast', 'heavy', 'Thunderstorms', null, 't'],
    96: ['overcast', 'hail', 'Thunderstorms With Hail', null, 't'],
    99: ['overcast', 'hail', 'Thunderstorms With Hail', null, 't']
  };

  // Last resort for unknown codes: read the description text.
  function fromText(text, night) {
    var s = String(text || '').toLowerCase();
    var heavy = /heavy|torrential|violent/.test(s);
    var shower = /shower/.test(s);
    var sky = shower ? 'partly' : 'cloudy';
    var precip = '';
    var flags = night ? 'n' : '';
    if (/thunder|lightning/.test(s)) {
      precip = 'rain';
      sky = shower ? 'partly' : 'overcast';
      flags += 't';
    } else if (/snow|blizzard|flurr/.test(s)) {
      precip = heavy ? 'heavysnow' : 'snow';
    } else if (/sleet|freezing/.test(s)) {
      precip = 'sleet';
    } else if (/hail/.test(s)) {
      precip = 'hail';
    } else if (/drizzle/.test(s)) {
      precip = 'drizzle';
    } else if (/rain/.test(s) || shower) {
      precip = heavy ? 'heavy' : 'rain';
    } else if (/fog|mist/.test(s)) {
      sky = 'fog';
    } else if (/haz|dust|sand|smoke/.test(s)) {
      sky = 'haze';
    } else if (/thick cloud|overcast/.test(s)) {
      sky = 'overcast';
    } else if (/partly|interval|mostly|mainly/.test(s)) {
      sky = 'partly';
    } else if (/cloud/.test(s)) {
      sky = 'cloudy';
    } else if (/sun|clear|fair|fine/.test(s)) {
      sky = 'clear';
    } else if (/wind|gale|breez/.test(s)) {
      sky = 'wind';
    }
    return sky + '/' + precip + '/' + flags;
  }

  function fromBBC(code, text) {
    if (Object.prototype.hasOwnProperty.call(BBC, code)) return BBC[code];
    return fromText(text, false);
  }

  function fromWMO(code, isDay) {
    var row = WMO[code];
    if (!row) return { icon: 'cloudy//' + (isDay ? '' : 'n'), text: 'Cloudy' };
    var flags = (isDay ? '' : 'n') + (row[4] || '');
    return {
      icon: row[0] + '/' + row[1] + '/' + flags,
      text: (!isDay && row[3]) ? row[3] : row[2]
    };
  }

  function parse(key) {
    var p = String(key || 'cloudy//').split('/');
    var flags = p[2] || '';
    return { sky: p[0] || 'cloudy', precip: p[1] || '', night: flags.indexOf('n') >= 0, thunder: flags.indexOf('t') >= 0 };
  }

  // Swap sun for moon (or back) on clear/partly icons to match the time of day.
  function withNight(key, night) {
    var p = parse(key);
    if (p.sky !== 'clear' && p.sky !== 'partly') return key;
    return p.sky + '/' + p.precip + '/' + (night ? 'n' : '') + (p.thunder ? 't' : '');
  }

  /* ------------------------------------------------------------- drawing */

  function f(n) { return Math.round(n * 100) / 100; }

  function cloud(cx, cy, s, fill) {
    return '<g transform="translate(' + f(cx) + ' ' + f(cy) + ') scale(' + f(s) + ')"><g class="i-cloud" fill="url(#' + fill + ')">' +
      '<circle cx="-14.75" cy="5.5" r="8"/><circle cx="-4.75" cy="-2.5" r="11"/>' +
      '<circle cx="7.75" cy="-1.5" r="9.5"/><circle cx="15.25" cy="6" r="7.5"/>' +
      '<rect x="-14.75" y="1.5" width="30" height="12"/></g></g>';
  }

  var RAYS = (function () {
    var out = '';
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4;
      out += '<line x1="' + f(Math.cos(a) * 14.5) + '" y1="' + f(Math.sin(a) * 14.5) + '" x2="' +
        f(Math.cos(a) * 20) + '" y2="' + f(Math.sin(a) * 20) + '"/>';
    }
    return out;
  })();

  function sun(cx, cy, s) {
    return '<g transform="translate(' + f(cx) + ' ' + f(cy) + ') scale(' + f(s) + ')">' +
      '<circle r="22" fill="url(#g-sun-glow)"/>' +
      '<g class="i-rays" stroke="#ffc234" stroke-width="3.2" stroke-linecap="round">' + RAYS + '</g>' +
      '<circle r="11" fill="url(#g-sun)"/></g>';
  }

  function moon(cx, cy, s) {
    return '<g transform="translate(' + f(cx) + ' ' + f(cy) + ') scale(' + f(s) + ')">' +
      '<circle cx="1" cy="1" r="21" fill="url(#g-moon-glow)"/>' +
      '<path class="i-moon" fill="url(#g-moon)" d="M-2.59 -14.78A15 15 0 1 0 14.2 4.82A13 13 0 0 1 -2.59 -14.78Z"/></g>';
  }

  function sparkle(x, y, r, delay) {
    return '<path class="i-spark" style="animation-delay:' + delay + 's" fill="#fff6d2" d="M' + x + ' ' + f(y - r) +
      'Q' + x + ' ' + y + ' ' + f(x + r) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + f(y + r) +
      'Q' + x + ' ' + y + ' ' + f(x - r) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + f(y - r) + 'Z"/>';
  }

  function celestial(night, cx, cy, s) { return night ? moon(cx, cy, s * 0.92) : sun(cx, cy, s); }

  function streaks(points, dx, dy, color, width, dur) {
    return points.map(function (p, i) {
      return '<line class="i-drop" style="animation-duration:' + dur + 's;animation-delay:-' + f(i * dur / points.length + 0.13 * i) +
        's" x1="' + p[0] + '" y1="' + p[1] + '" x2="' + f(p[0] + dx) + '" y2="' + f(p[1] + dy) +
        '" stroke="' + color + '" stroke-width="' + width + '" stroke-linecap="round"/>';
    }).join('');
  }

  function flakes(points, r) {
    var c = f(r * 0.866), h = f(r * 0.5);
    var d = 'M0 -' + r + 'V' + r + 'M-' + c + ' -' + h + 'L' + c + ' ' + h + 'M-' + c + ' ' + h + 'L' + c + ' -' + h;
    return points.map(function (p, i) {
      return '<g transform="translate(' + p[0] + ' ' + p[1] + ')"><g class="i-flake" style="animation-delay:-' + f(i * 0.7) +
        's"><path d="' + d + '" stroke="#fff" stroke-width="2.1" stroke-linecap="round" fill="none"/></g></g>';
    }).join('');
  }

  function hailstones(points) {
    return points.map(function (p, i) {
      return '<circle class="i-drop" style="animation-duration:.9s;animation-delay:-' + f(i * 0.21) + 's" cx="' + p[0] + '" cy="' + p[1] +
        '" r="2.5" fill="#eef7ff" stroke="#9bd3ff" stroke-width="1.2"/>';
    }).join('');
  }

  function bolt() {
    return '<path class="i-bolt" fill="url(#g-bolt)" d="M34 39L25 52H31L27.5 61L39.5 47H33.5L37.5 39Z"/>';
  }

  function lines(rows, color) {
    return rows.map(function (r, i) {
      return '<line class="i-fog" style="animation-delay:-' + f(i * 1.3) + 's" x1="' + r[0] + '" y1="' + r[2] + '" x2="' + r[1] + '" y2="' + r[2] +
        '" stroke="' + color + '" stroke-width="3.4" stroke-linecap="round"/>';
    }).join('');
  }

  function precipitation(type, thunder) {
    var out = '';
    if (thunder) {
      out += bolt();
      if (type === 'rain' || type === 'heavy') out += streaks([[20, 45], [47, 45]], -3, 8, '#6cc6ff', 3, 1.1);
      if (type === 'hail') out += hailstones([[20, 49], [47, 50]]);
      return out;
    }
    switch (type) {
      case 'drizzle':
        return streaks([[22, 46], [30, 51], [38, 46], [46, 51], [34, 57]], -1.2, 3.6, '#92d3ff', 2.6, 1.4);
      case 'rain':
        return streaks([[24, 45], [33, 48], [42, 45]], -3.2, 9, '#6cc6ff', 3, 1.1);
      case 'heavy':
        return streaks([[19, 45], [26, 48], [33, 45], [40, 48], [47, 45]], -3.6, 11, '#4fb3ff', 3, 0.9);
      case 'sleet':
        return streaks([[22, 45], [40, 45]], -3, 8.5, '#6cc6ff', 3, 1.1) + flakes([[31, 51], [47, 55]], 3.4);
      case 'hail':
        return hailstones([[23, 48], [33, 52], [43, 48], [28, 58], [38, 59]]);
      case 'snow':
        return flakes([[23, 48], [33, 54], [43, 48]], 3.6);
      case 'heavysnow':
        return flakes([[20, 47], [30, 52], [40, 47], [25, 58], [35, 59], [46, 55]], 3);
    }
    return '';
  }

  // Build the SVG for an icon key. opts.anim adds the gentle CSS animations
  // (used only on the big hero icon to keep old TVs smooth).
  function svg(key, opts) {
    opts = opts || {};
    var p = parse(key);
    var wet = !!p.precip || p.thunder;
    var body = '';

    switch (p.sky) {
      case 'clear':
        body = p.night ?
          moon(29, 34, 1.12) + sparkle(47, 15, 3.6, 0) + sparkle(54, 28, 2.4, 1.2) :
          sun(32, 32, 1.12);
        if (wet) body = celestial(p.night, 21, 16, 0.66) + cloud(34, 29, 0.86, 'g-cloud');
        break;
      case 'partly':
        body = wet ?
          celestial(p.night, 21, 16, 0.66) + cloud(34, 29, 0.86, p.thunder || p.precip === 'heavy' ? 'g-cloud-grey' : 'g-cloud') :
          celestial(p.night, 23, 22, 0.8) + cloud(35, 38, 0.84, 'g-cloud');
        break;
      case 'overcast':
        body = wet ?
          cloud(41, 18, 0.6, 'g-cloud-back') + cloud(31, 28, 0.96, p.thunder || p.precip === 'heavy' ? 'g-cloud-dark' : 'g-cloud-grey') :
          cloud(40, 24, 0.66, 'g-cloud-back') + cloud(30, 36, 0.96, 'g-cloud-grey');
        break;
      case 'fog':
        body = cloud(32, 24, 0.84, 'g-cloud') + lines([[12, 44, 42], [20, 52, 49], [14, 46, 56]], '#e3e9f0');
        break;
      case 'haze':
        body = sun(32, 25, 0.8) + lines([[12, 44, 44], [20, 52, 51], [14, 46, 58]], '#eadfca');
        break;
      case 'wind':
        body = '<g class="i-fog" fill="none" stroke="#e8eef6" stroke-width="3.4" stroke-linecap="round">' +
          '<path d="M9 26H37a6 6 0 1 0 -6 -6"/><path d="M9 35H47a7 7 0 1 1 -7 7"/><path d="M9 44H29a5 5 0 1 1 -5 5"/></g>';
        break;
      default: // cloudy
        body = wet ? cloud(32, 27, 0.98, p.thunder ? 'g-cloud-grey' : 'g-cloud') :
          cloud(44, 22, 0.56, 'g-cloud-grey') + cloud(31, 35, 0.98, 'g-cloud');
    }

    if (wet) body += precipitation(p.precip, p.thunder);

    return '<svg class="wx-icon' + (opts.anim ? ' wx-anim' : '') + '" viewBox="0 0 64 64" aria-hidden="true">' + body + '</svg>';
  }

  /* -------------------------------------------------------------- glyphs */

  function polar(r, a) { return f(12 + r * Math.cos(a)) + ' ' + f(12 + r * Math.sin(a)); }

  var GEAR = (function () {
    var n = 8, step = Math.PI * 2 / n, pts = [];
    for (var i = 0; i < n; i++) {
      var a = i * step - Math.PI / 2;
      pts.push(polar(8, a - step * 0.36), polar(10.6, a - step * 0.2), polar(10.6, a + step * 0.2), polar(8, a + step * 0.36));
    }
    return 'M' + pts.join('L') + 'ZM15.3 12a3.3 3.3 0 1 0 -6.6 0a3.3 3.3 0 1 0 6.6 0Z';
  })();

  var STAR = (function () {
    var pts = [];
    for (var i = 0; i < 10; i++) pts.push(polar(i % 2 ? 4.3 : 10, -Math.PI / 2 + i * Math.PI / 5));
    return 'M' + pts.join('L') + 'Z';
  })();

  var GLYPHS = {
    plus: 'M10.75 4h2.5v6.75H20v2.5h-6.75V20h-2.5v-6.75H4v-2.5h6.75z',
    gear: GEAR,
    star: STAR,
    close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    pin: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z',
    home: 'M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z',
    drop: 'M12 2.6c-.3.4-6.6 8-6.6 12.4a6.6 6.6 0 0 0 13.2 0C18.6 10.6 12.3 3 12 2.6z',
    arrow: 'M12 3l6 9h-4.5v9h-3v-9H6z',
    refresh: 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
    search: 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
    backspace: 'M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-7-7zm3.6 3.6l-1.4 1.4 2 2-2 2 1.4 1.4 2-2 2 2 1.4-1.4-2-2 2-2-1.4-1.4-2 2z',
    list: 'M4 6h2.5v2.5H4zM8.5 6H20v2.5H8.5zM4 10.75h2.5v2.5H4zM8.5 10.75H20v2.5H8.5zM4 15.5h2.5V18H4zM8.5 15.5H20V18H8.5z',
    moon: 'M10.5 3.2a8.8 8.8 0 1 0 10.3 10.3A7 7 0 0 1 10.5 3.2z',
    chevronLeft: 'M15 5l1.6 1.6L11.2 12l5.4 5.4L15 19l-7-7z',
    chevronRight: 'M9 5l7 7-7 7-1.6-1.6L12.8 12 7.4 6.6z',
    check: 'M9.5 16.2L5.3 12l-1.4 1.4 5.6 5.6 12-12-1.4-1.4z',
    up: 'M12 7l6 6-1.6 1.6L12 10.2l-4.4 4.4L6 13z',
    down: 'M12 17l-6-6 1.6-1.6 4.4 4.4 4.4-4.4L18 11z'
  };

  function glyph(name, cls, style) {
    return '<svg class="glyph' + (cls ? ' ' + cls : '') + '"' + (style ? ' style="' + style + '"' : '') +
      ' viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="' + (GLYPHS[name] || '') + '"/></svg>';
  }

  WX.icons = {
    fromBBC: fromBBC, fromWMO: fromWMO, fromText: fromText, parse: parse, withNight: withNight,
    svg: svg, glyph: glyph
  };
})(window.WX);
