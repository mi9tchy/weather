/*
 * Rendering of the main screen: place chips, hero panel, 10-day list,
 * hourly strip, status line and clock. Views read the app state (S) and the
 * computed model (M, see app.js) and write HTML; they hold no state.
 */
(function (WX) {
  'use strict';

  var U = WX.util;
  var $ = U.$, esc = U.esc, isNum = U.isNum;
  var icon = function (key, anim) { return WX.icons.svg(key, { anim: anim }); };
  var glyph = function (name, cls, style) { return WX.icons.glyph(name, cls, style); };

  var CELL_REM = 14.1;   // hourly cell width
  var CELL_PX = 141;     // the same in design pixels (1rem = 10px at 1920x1080)
  var STRIP_PAD = 0.6;
  var VISIBLE_HOURS = 12;

  function T(S, c, f) { return U.fmtTemp(c, f, S.settings.tempUnit); }
  function Tn(S, c, f) { return U.tempVal(c, f, S.settings.tempUnit); }
  function windUnit(S) { return U.WIND_LABEL[S.settings.windUnit] || 'mph'; }
  function windNum(S, x, gust) {
    return gust ? U.windVal(x.gustMph, x.gustKph, S.settings.windUnit) : U.windVal(x.windMph, x.windKph, S.settings.windUnit);
  }

  /* --------------------------------------------------------------- places */

  function renderPlaces(S) {
    var html = S.places.map(function (p, i) {
      return '<div class="chip focusable' + (i === S.index ? ' current' : '') + '" data-i="' + i + '" data-key="place-' + esc(p.id) + '">' +
        (i === 0 ? glyph('home', 'chip-home') : '') + '<span>' + esc(p.name) + '</span></div>';
    }).join('');
    html += '<div class="chip round focusable" data-action="add" data-key="add" title="Add a place">' + glyph('plus') + '</div>';
    $('#places').innerHTML = html;
  }

  function ensureChipVisible(el) {
    var box = $('#places');
    if (!el || !box.contains(el)) return;
    var left = el.offsetLeft, right = left + el.offsetWidth;
    if (left - 12 < box.scrollLeft) box.scrollLeft = Math.max(0, left - 12);
    else if (right + 12 > box.scrollLeft + box.clientWidth) box.scrollLeft = right + 12 - box.clientWidth;
  }

  /* ---------------------------------------------------------------- tiles */

  function artGauge(pct, color) {
    var p = U.clamp(isNum(pct) ? pct : 0, 0, 100) / 100;
    var h = Math.max(p * 40, p > 0 ? 6 : 0);
    return '<svg viewBox="0 0 48 48"><rect x="19" y="4" width="10" height="40" rx="5" fill="rgba(255,255,255,.16)"/>' +
      (h ? '<rect x="19" y="' + (44 - h).toFixed(1) + '" width="10" height="' + h.toFixed(1) + '" rx="5" fill="' + color + '"/>' : '') + '</svg>';
  }

  function artCompass(dir) {
    var deg = U.compassToDeg(dir);
    return '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="2"/>' +
      '<line x1="24" y1="2" x2="24" y2="8" stroke="rgba(255,255,255,.7)" stroke-width="2.5" stroke-linecap="round"/>' +
      (deg === null ? '' : '<g transform="rotate(' + ((deg + 180) % 360) + ' 24 24)"><path d="M24 9l7.5 14H26.5v15h-5V23H16.5z" fill="#fff"/></g>') +
      '</svg>';
  }

  function artBand(text) {
    var c = U.bandColor(text);
    return '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="15" fill="none" stroke="' + c + '" stroke-opacity=".35" stroke-width="3"/>' +
      '<circle cx="24" cy="24" r="8.5" fill="' + c + '"/></svg>';
  }

  function artSun(day, now, isToday) {
    var rise = U.slotMins(day.sunrise), set = U.slotMins(day.sunset);
    var dot = '';
    if (isToday && rise !== null && set !== null && set > rise && now) {
      var f = U.clamp((now.mins - rise) / (set - rise), 0, 1);
      var a = Math.PI * (1 - f);
      var up = now.mins >= rise && now.mins <= set;
      dot = '<circle cx="' + (24 + 20 * Math.cos(a)).toFixed(1) + '" cy="' + (40 - 20 * Math.sin(a)).toFixed(1) +
        '" r="4.5" fill="' + (up ? '#ffd166' : 'rgba(255,255,255,.45)') + '"/>';
    }
    return '<svg viewBox="0 0 48 48"><line x1="2" y1="40" x2="46" y2="40" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>' +
      '<path d="M4 40A20 20 0 0 1 44 40" fill="none" stroke="rgba(255,214,102,.6)" stroke-width="2" stroke-dasharray="3 3"/>' + dot + '</svg>';
  }

  function artTrend(trend) {
    var t = String(trend || '').toLowerCase();
    if (t.indexOf('ris') === 0) return glyph('up', 'trend');
    if (t.indexOf('fall') === 0) return glyph('down', 'trend');
    return '';
  }

  function precipWord(p) {
    if (!isNum(p)) return '';
    if (p < 10) return 'Dry';
    if (p < 30) return 'Unlikely';
    if (p < 60) return 'Possible';
    if (p < 80) return 'Likely';
    return 'Very likely';
  }

  function humidityWord(h) {
    if (!isNum(h)) return '';
    if (h < 30) return 'Dry air';
    if (h < 60) return 'Comfortable';
    if (h < 80) return 'Humid';
    return 'Very humid';
  }

  var TILE = {
    rain: function (S, x) {
      if (!isNum(x.precip)) return null;
      return { label: 'Chance of rain', value: x.precip, unit: '%', sub: precipWord(x.precip), art: artGauge(x.precip, '#7cc8ff') };
    },
    wind: function (S, x) {
      var v = windNum(S, x), g = windNum(S, x, true);
      if (v === null) return null;
      var gusty = g !== null && g > v;
      var dir = U.compassName(x.windDir);
      if (gusty && dir.length > 10) dir = x.windDir; // "SSW" keeps "gusts" readable
      var sub = [dir, gusty ? 'gusts ' + g : ''].filter(Boolean).join(' · ');
      return { label: 'Wind', value: v, unit: windUnit(S), sub: sub ? sub.charAt(0).toUpperCase() + sub.slice(1) : '', art: artCompass(x.windDir) };
    },
    humidity: function (S, x) {
      if (!isNum(x.humidity)) return null;
      return { label: 'Humidity', value: x.humidity, unit: '%', sub: humidityWord(x.humidity), art: artGauge(x.humidity, '#9be3d3') };
    },
    pressure: function (S, x) {
      if (!isNum(x.pressure)) return null;
      return { label: 'Pressure', value: x.pressure, unit: 'mb', sub: x.pressureTrend || '', art: artTrend(x.pressureTrend) };
    },
    visibility: function (S, x) {
      if (!x.visibility) return null;
      return { label: 'Visibility', value: U.titleCase(x.visibility), unit: '', sub: '' };
    },
    feels: function (S, x) {
      var v = Tn(S, x.feelsC, x.feelsF);
      if (v === null) return null;
      return { label: 'Feels like', value: v + '°', unit: '', sub: '' };
    },
    uv: function (S, d) {
      if (!isNum(d.uv)) return null;
      return { label: 'UV index', value: d.uv, unit: '', sub: d.uvText || '', art: artBand(d.uvText) };
    },
    pollen: function (S, d) {
      if (!d.pollenText) return null;
      return { label: 'Pollen', value: U.titleCase(d.pollenText), unit: '', sub: isNum(d.pollen) ? 'Index ' + d.pollen : '', art: artBand(d.pollenText) };
    },
    pollution: function (S, d) {
      if (!d.pollutionText) return null;
      return { label: 'Air pollution', value: U.titleCase(d.pollutionText), unit: '', sub: isNum(d.pollution) ? 'Index ' + d.pollution + ' of 10' : '', art: artBand(d.pollutionText) };
    },
    gusts: function (S, d) {
      var g = windNum(S, d, true);
      if (g === null) return null;
      return { label: 'Gusts up to', value: g, unit: windUnit(S), sub: '' };
    },
    sun: function (S, d, M, isToday) {
      if (!d || !d.sunrise || !d.sunset) return null;
      var c24 = S.settings.clock24;
      var len = U.fmtDuration(U.slotMins(d.sunset) - U.slotMins(d.sunrise));
      return {
        label: 'Sunrise', value: U.fmtSlot(d.sunrise, c24), unit: '',
        sub: 'Sunset ' + U.fmtSlot(d.sunset, c24) + (len ? ' · ' + len : ''),
        art: artSun(d, M.now, isToday)
      };
    }
  };

  function tiles(list) {
    return list.filter(Boolean).slice(0, 6).map(function (t) {
      return '<div class="tile' + (t.art ? ' has-art' : '') + '"><div class="tile-label">' + esc(t.label) + '</div>' +
        '<div class="tile-value">' + esc(t.value) + (t.unit ? '<small>' + esc(t.unit) + '</small>' : '') + '</div>' +
        '<div class="tile-sub">' + esc(t.sub || '') + '</div>' + (t.art ? '<div class="tile-art">' + t.art + '</div>' : '') + '</div>';
    }).join('');
  }

  /* ----------------------------------------------------------------- hero */

  function placeLine(S, M, place) {
    var sub = WX.weather.subtitle(place);
    if (M && M.localTime) sub += (sub ? ' · ' : '') + M.localTime + ' local time';
    return '<div class="hero-sub">' + esc(sub) + '</div>';
  }

  function welcomeView() {
    var h = new Date().getHours();
    return '<div class="welcome">' +
      '<div class="welcome-icon">' + icon(h < 7 || h >= 19 ? 'partly//n' : 'partly//', true) + '</div>' +
      '<h1>Welcome to Weather</h1>' +
      '<p>Add your town or city to see live conditions, hour-by-hour detail and a 10-day forecast.</p>' +
      '<div class="cta focusable" data-action="add" data-key="welcome-add">' + glyph('search') + '<span>Find a place</span></div>' +
      '</div>';
  }

  function loadingView(S, place) {
    return '<div class="hero-place"><span class="name">' + esc(place.name) + '</span></div>' + placeLine(S, null, place) +
      '<div class="hero-loading"><div class="spinner big"></div><div>Getting the latest forecast…</div></div>';
  }

  function errorView(S, place) {
    return '<div class="hero-place"><span class="name">' + esc(place.name) + '</span></div>' + placeLine(S, null, place) +
      '<div class="hero-message"><h2>The forecast could not be loaded</h2><p>' + esc(S.error) +
      '. Check the TV’s internet connection, then try again.</p>' +
      '<div class="cta focusable" data-action="refresh" data-key="retry">' + glyph('refresh') + '<span>Try again</span></div></div>';
  }

  // "Today" / "Tonight" / "Tomorrow" / weekday. `slot` ('HH:MM') labels a single hour.
  function dayLabel(M, dateKey, long, slot) {
    var today = M.now.dateKey;
    var h = slot ? +String(slot).slice(0, 2) : null;
    if (dateKey < today) return 'Tonight';
    if (dateKey === today) {
      if (h !== null) return h >= 18 ? 'Tonight' : 'Today';
      return M.night && M.now.h >= 12 ? 'Tonight' : 'Today';
    }
    if (dateKey === U.addDays(today, 1)) {
      return h !== null && h < 6 && M.now.h >= 12 ? 'Tonight' : 'Tomorrow';
    }
    return long ? U.fmtDateLong(dateKey) : U.fmtWeekday(dateKey);
  }

  function renderHero(S, M) {
    var el = $('#hero');
    var place = S.places[S.index];
    if (!place) { el.innerHTML = welcomeView(); return; }
    if (!M) { el.innerHTML = S.error ? errorView(S, place) : loadingView(S, place); return; }

    var unit = S.settings.tempUnit, c24 = S.settings.clock24;
    var day0 = M.days[0] || {};
    var mode = 'now';
    var x = M.current, d = day0;
    if (S.heroHour !== null && M.strip[S.heroHour]) {
      mode = 'hour';
      x = M.strip[S.heroHour];
      d = M.dayOf(x) || day0;
    } else if (S.selectedDay > 0 && M.days[S.selectedDay]) {
      mode = 'day';
      x = d = M.days[S.selectedDay];
    }

    var badge, big, cond, descText, meta, note = '', tileList, iconKey;
    if (mode === 'now') {
      badge = 'Now';
      iconKey = M.heroIcon;
      big = '<span class="num">' + esc(Tn(S, x.tempC, x.tempF) === null ? '–' : Tn(S, x.tempC, x.tempF)) + '</span><span class="deg">°</span><span class="unit">' + unit + '</span>';
      cond = x.text;
      descText = x.desc;
      meta = 'H ' + T(S, day0.maxC, day0.maxF) + '&ensp;L ' + T(S, day0.minC, day0.minF) +
        (Tn(S, x.feelsC, x.feelsF) !== null ? '&ensp;·&ensp;Feels like ' + T(S, x.feelsC, x.feelsF) : '');
      if (x.station && x.station.name) {
        note = 'Observed' + (x.observedAt ? ' at ' + U.fmtSlot(x.observedAt, c24) : '') + ' · ' + x.station.name + ' weather station';
      }
      tileList = [TILE.wind(S, x), TILE.rain(S, x), TILE.humidity(S, x), TILE.pressure(S, x), TILE.visibility(S, x),
        TILE.sun(S, day0, M, true), TILE.uv(S, day0), TILE.feels(S, x)];
    } else if (mode === 'day') {
      badge = dayLabel(M, x.date, true);
      iconKey = x.icon;
      big = '<span class="num">' + esc(Tn(S, x.maxC, x.maxF) === null ? '–' : Tn(S, x.maxC, x.maxF)) + '</span><span class="deg">°</span>' +
        '<span class="lo">/ ' + T(S, x.minC, x.minF) + '</span>';
      cond = x.text;
      descText = x.desc;
      meta = 'High ' + T(S, x.maxC, x.maxF) + '&ensp;·&ensp;Low ' + T(S, x.minC, x.minF);
      tileList = [TILE.rain(S, x), TILE.wind(S, x), TILE.uv(S, x), TILE.pollen(S, x), TILE.pollution(S, x),
        TILE.sun(S, x, M, false), TILE.gusts(S, x)];
    } else {
      badge = dayLabel(M, x.d, false, x.t) + ' · ' + U.fmtSlot(x.t, c24);
      iconKey = x.icon;
      big = '<span class="num">' + esc(Tn(S, x.tempC, x.tempF) === null ? '–' : Tn(S, x.tempC, x.tempF)) + '</span><span class="deg">°</span><span class="unit">' + unit + '</span>';
      cond = x.text;
      descText = x.desc;
      meta = Tn(S, x.feelsC, x.feelsF) !== null ? 'Feels like ' + T(S, x.feelsC, x.feelsF) : '';
      tileList = [TILE.rain(S, x), TILE.wind(S, x), TILE.humidity(S, x), TILE.pressure(S, x), TILE.visibility(S, x), TILE.feels(S, x)];
    }

    el.innerHTML =
      '<div class="hero-place"><span class="name">' + esc(place.name) + '</span><span class="badge mode-' + mode + '">' + esc(badge) + '</span></div>' +
      placeLine(S, M, place) +
      '<div class="hero-main">' +
        '<div class="hero-icon">' + icon(iconKey, true) + '</div>' +
        '<div class="hero-temp">' + big + '</div>' +
        '<div class="hero-cond"><div class="cond-text">' + esc(cond || '') + '</div>' +
          '<div class="cond-desc">' + esc(descText || '') + '</div>' +
          (meta ? '<div class="cond-meta">' + meta + '</div>' : '') +
          (note ? '<div class="cond-note">' + esc(note) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="tiles">' + tiles(tileList) + '</div>';
  }

  /* ----------------------------------------------------------------- days */

  function renderDays(S, M) {
    var list = $('#day-list');
    if (!M) {
      var rows = '';
      for (var k = 0; k < 10; k++) rows += '<div class="day skeleton"><i></i></div>';
      list.innerHTML = rows;
      return;
    }
    var unit = S.settings.tempUnit;
    var all = [];
    M.days.forEach(function (d) {
      [Tn(S, d.minC, d.minF), Tn(S, d.maxC, d.maxF)].forEach(function (v) { if (v !== null) all.push(v); });
    });
    var nowT = Tn(S, M.current.tempC, M.current.tempF);
    if (nowT !== null) all.push(nowT);
    var gmin = all.length ? Math.min.apply(null, all) : 0;
    var gmax = all.length ? Math.max.apply(null, all) : 1;
    var span = Math.max(1, gmax - gmin);

    list.innerHTML = M.days.map(function (d, i) {
      var lo = Tn(S, d.minC, d.minF), hi = Tn(S, d.maxC, d.maxF);
      var bar = '';
      if (lo !== null && hi !== null) {
        var left = (lo - gmin) / span * 100;
        var width = Math.max(3, (hi - lo) / span * 100);
        bar = '<i style="left:' + left.toFixed(1) + '%;width:' + Math.min(width, 100 - left).toFixed(1) +
          '%;background:linear-gradient(90deg,' + U.tempColor(d.minC) + ',' + U.tempColor(d.maxC) + ')"></i>';
        if (i === 0 && nowT !== null) bar += '<b style="left:' + ((nowT - gmin) / span * 100).toFixed(1) + '%"></b>';
      }
      var name = i === 0 ? dayLabel(M, d.date) : U.fmtWeekday(d.date, true);
      var sub = i === 0 ? '' : String(U.parseDateKey(d.date).d);
      var pop = isNum(d.precip) ? d.precip : null;
      return '<div class="day focusable' + (i === S.selectedDay ? ' selected' : '') + '" data-i="' + i + '" data-key="day-' + i + '">' +
        '<div class="day-name">' + esc(name) + (sub ? '<small>' + sub + '</small>' : '') + '</div>' +
        '<div class="day-icon">' + icon(d.icon) + '</div>' +
        '<div class="day-pop' + (pop !== null && pop >= 20 ? '' : ' dim') + '">' + (pop === null ? '' : glyph('drop') + pop + '%') + '</div>' +
        '<div class="day-lo">' + (lo === null ? '–' : lo + '°') + '</div>' +
        '<div class="day-bar">' + bar + '</div>' +
        '<div class="day-hi">' + (hi === null ? '–' : hi + '°') + '</div>' +
        '</div>';
    }).join('');
  }

  function markSelectedDay(S) {
    U.$$('#day-list .day').forEach(function (el) {
      el.classList.toggle('selected', +el.getAttribute('data-i') === S.selectedDay);
    });
  }

  /* ---------------------------------------------------------------- hours */

  function smoothPath(pts) {
    if (pts.length < 2) return '';
    var d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += 'C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ' ' +
        p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    }
    return d;
  }

  function renderHours(S, M) {
    var track = $('#hour-track');
    var title = $('#hourly-title');
    if (!M || !M.strip.length) {
      track.innerHTML = M ? '<div class="strip-empty">No hourly detail for this day</div>' : '';
      track.style.width = '';
      title.textContent = M ? M.stripTitle : 'Hourly forecast';
      return;
    }
    title.textContent = M.stripTitle;
    var c24 = S.settings.clock24;
    var hours = M.strip;
    var temps = hours.map(function (h) { return Tn(S, h.tempC, h.tempF); });
    var valid = temps.filter(isNum);
    var tmin = Math.min.apply(null, valid), tmax = Math.max.apply(null, valid);
    var span = Math.max(1, tmax - tmin);
    var Y0 = 32, Y1 = 56;
    var pts = [];
    temps.forEach(function (t, i) {
      if (t !== null) pts.push([i * CELL_PX + CELL_PX / 2, Y1 - (t - tmin) / span * (Y1 - Y0)]);
    });

    var cells = hours.map(function (h, i) {
      var t = temps[i];
      var y = t === null ? Y1 : Y1 - (t - tmin) / span * (Y1 - Y0);
      var isNow = S.selectedDay === 0 && h.d === M.now.dateKey && +h.t.slice(0, 2) === M.now.h;
      var pop = isNum(h.precip) ? h.precip : null;
      var ws = windNum(S, h);
      var deg = U.compassToDeg(h.windDir);
      return '<div class="hour focusable' + (isNow ? ' now' : '') + '" data-i="' + i + '" data-key="hour-' + i + '" style="left:' +
        (STRIP_PAD + i * CELL_REM).toFixed(1) + 'rem">' +
        '<div class="hour-time">' + (isNow ? 'Now' : esc(U.fmtSlot(h.t, c24))) + '</div>' +
        '<div class="hour-icon">' + icon(h.icon) + '</div>' +
        (t === null ? '' : '<div class="hour-temp" style="top:' + ((88 + y - 34) / 10).toFixed(2) + 'rem">' + t + '°</div>') +
        '<div class="hour-pop' + (pop !== null && pop >= 10 ? '' : ' dim') + '">' + glyph('drop') + (pop === null ? '–' : pop + '%') + '</div>' +
        '<div class="hour-wind">' + (deg === null ? '' : glyph('arrow', '', 'transform:rotate(' + ((deg + 180) % 360) + 'deg)')) +
          (ws === null ? '–' : ws) + '</div>' +
        '</div>';
    }).join('');

    var w = hours.length * CELL_PX;
    var line = smoothPath(pts);
    var area = line && pts.length > 1 ? line + 'L' + pts[pts.length - 1][0].toFixed(1) + ' 64L' + pts[0][0].toFixed(1) + ' 64Z' : '';
    var dots = pts.map(function (p) { return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.6"/>'; }).join('');
    var chart = '<svg class="hour-chart" style="left:' + STRIP_PAD + 'rem;width:' + (hours.length * CELL_REM).toFixed(1) +
      'rem" viewBox="0 0 ' + w + ' 64" preserveAspectRatio="none" aria-hidden="true">' +
      (area ? '<path class="area" d="' + area + '" fill="url(#g-chart)"/>' : '') +
      (line ? '<path class="line" d="' + line + '"/>' : '') + '<g class="dots">' + dots + '</g></svg>';

    track.style.width = (hours.length * CELL_REM + STRIP_PAD * 2).toFixed(1) + 'rem';
    track.innerHTML = chart + cells;
    applyStripOffset(S);
  }

  function applyStripOffset(S) {
    $('#hour-track').style.transform = 'translate3d(' + (-S.stripStart * CELL_REM).toFixed(1) + 'rem,0,0)';
  }

  // Scroll the strip so cell i is comfortably on screen.
  function ensureHourVisible(S, M, i) {
    var n = M ? M.strip.length : 0;
    var start = S.stripStart;
    if (i < start + 1) start = Math.max(0, i - 1);
    else if (i > start + VISIBLE_HOURS - 2) start = Math.min(Math.max(0, n - VISIBLE_HOURS), i - VISIBLE_HOURS + 2);
    if (start !== S.stripStart) {
      S.stripStart = start;
      applyStripOffset(S);
    }
  }

  /* --------------------------------------------------------- status, clock */

  function renderStatus(S) {
    var parts = [];
    var data = S.data;
    if (S.loading) parts.push('<span class="spinner"></span>Updating…');
    if (data) {
      var src = WX.weather.PROVIDERS[data.source] ? WX.weather.PROVIDERS[data.source].name : data.source;
      parts.push('Forecast from ' + esc(src) + (data.fallback ? ' (backup source)' : ''));
      if (!S.loading) parts.push('Updated ' + U.fmtClock(new Date(data.fetchedAt), S.settings.clock24));
      if (S.error) parts.push('<span class="warn">Offline · showing the saved forecast</span>');
    }
    $('#status').innerHTML = parts.join('<span class="sep">·</span>');
    $('#legend-units').textContent = S.settings.tempUnit === 'C' ? 'Show °F' : 'Show °C';
  }

  function renderClock(S) {
    var now = new Date();
    $('#clock-time').textContent = U.fmtClock(now, S.settings.clock24);
    $('#clock-date').textContent = U.fmtDeviceDate(now);
  }

  WX.views = {
    renderPlaces: renderPlaces,
    ensureChipVisible: ensureChipVisible,
    renderHero: renderHero,
    renderDays: renderDays,
    markSelectedDay: markSelectedDay,
    renderHours: renderHours,
    ensureHourVisible: ensureHourVisible,
    applyStripOffset: applyStripOffset,
    renderStatus: renderStatus,
    renderClock: renderClock,
    dayLabel: dayLabel
  };
})(window.WX);
