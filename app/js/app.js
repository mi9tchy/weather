/*
 * App controller: state, loading and caching forecasts, remote keys,
 * timers and the webOS app lifecycle.
 */
(function (WX) {
  'use strict';

  var U = WX.util, V = WX.views;
  var $ = U.$;

  var VERSION = '1.0.0';
  var MAX_PLACES = 12;
  var REFRESH_MS = 15 * 60 * 1000;   // background refresh interval
  var STALE_MS = 10 * 60 * 1000;     // refresh on switch/return when older than this
  var RETRY_MS = 2 * 60 * 1000;      // retry interval after a failed load

  var US = /-US$/i.test(U.LANG);
  var MPH = US || /-(GB|IE)$/i.test(U.LANG);
  var DEFAULTS = {
    tempUnit: US ? 'F' : 'C',
    windUnit: MPH ? 'mph' : 'kph',
    clock24: !US,
    effects: true,
    source: 'bbc',
    ambient: 0
  };
  var ALLOWED = {
    tempUnit: ['C', 'F'], windUnit: ['mph', 'kph', 'ms'], clock24: [true, false],
    effects: [true, false], source: ['bbc', 'openmeteo'], ambient: [0, 5, 15, 30]
  };

  function loadSettings() {
    var saved = U.store.get('settings', {}) || {};
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      out[k] = ALLOWED[k].indexOf(saved[k]) >= 0 ? saved[k] : DEFAULTS[k];
    });
    return out;
  }

  function loadPlaces() {
    var list = U.store.get('places', []);
    return (Array.isArray(list) ? list : []).filter(function (p) {
      return p && p.id && p.name;
    }).slice(0, MAX_PLACES);
  }

  var S = WX.state = {
    places: loadPlaces(),
    index: 0,
    settings: loadSettings(),
    data: null,
    loading: false,
    error: null,
    selectedDay: 0,
    heroHour: null,
    stripStart: 0
  };

  var M = null;
  var loadSeq = 0;
  var lastAttempt = 0;
  var lastActivity = Date.now();
  var lastHourKey = '';
  var dayTimer = 0, heroTimer = 0;

  /* ---------------------------------------------------------------- model */

  function hourKey(h) { return h.d + 'T' + h.t; }

  function fromHour(h, fallback) {
    if (!h) return fallback;
    return {
      tempC: h.tempC, tempF: h.tempF, feelsC: h.feelsC, feelsF: h.feelsF,
      icon: h.icon, text: h.text, desc: h.desc, precip: h.precip,
      windMph: h.windMph, windKph: h.windKph, windDir: h.windDir,
      gustMph: h.gustMph, gustKph: h.gustKph,
      humidity: h.humidity, pressure: h.pressure, pressureTrend: null,
      visibility: h.visibility, station: null, observedAt: null
    };
  }

  // Derive everything the views need for "now" at the place, so a cached
  // forecast still shows the right hours and day/night hours later.
  function computeModel() {
    var place = S.places[S.index];
    var data = S.data;
    if (!place || !data || !data.days || !data.days.length) return null;

    var now = U.placeNow(place, data);
    var days = data.days.filter(function (d) {
      if (d.date >= now.dateKey) return true;
      return d.hours.some(function (h) { return hourKey(h) >= now.hourKey; });
    });
    if (!days.length) return null;

    var upcoming = [];
    days.forEach(function (d) {
      d.hours.forEach(function (h) { if (hourKey(h) >= now.hourKey) upcoming.push(h); });
    });

    var fresh = Date.now() - (data.fetchedAt || 0) < 75 * 60 * 1000;
    var current = fresh ? data.current : fromHour(upcoming[0], data.current);

    var day0 = days[0];
    var rise = U.slotMins(day0.sunrise), set = U.slotMins(day0.sunset);
    var night;
    if (rise !== null && set !== null) night = now.mins < rise || now.mins >= set;
    else if (typeof data.isNight === 'boolean') night = data.isNight;
    else night = now.h < 7 || now.h >= 19;

    var twilight = '';
    if (rise !== null && Math.abs(now.mins - rise) <= 40) twilight = 'dawn';
    else if (set !== null && Math.abs(now.mins - set) <= 40) twilight = 'dusk';

    var device = new Date();
    var localTime = (now.h !== device.getHours() || Math.abs(now.mi - device.getMinutes()) > 1) ?
      U.fmtHM(now.h, now.mi, S.settings.clock24) : '';

    var model = {
      place: place, data: data, now: now, fresh: fresh, days: days, upcoming: upcoming,
      current: current, night: night, twilight: twilight, localTime: localTime,
      heroIcon: WX.icons.withNight(current.icon, night),
      dayOf: function (h) {
        for (var i = 0; i < days.length; i++) if (days[i].hours.indexOf(h) >= 0) return days[i];
        return null;
      }
    };

    if (S.selectedDay >= days.length) S.selectedDay = 0;
    if (S.selectedDay > 0) {
      model.strip = days[S.selectedDay].hours;
      model.stripTitle = V.dayLabel(model, days[S.selectedDay].date, true) + ' · hour by hour';
    } else {
      model.strip = upcoming.slice(0, 24);
      model.stripTitle = 'Next 24 hours';
    }
    if (S.heroHour !== null && S.heroHour >= model.strip.length) S.heroHour = null;
    return model;
  }

  /* --------------------------------------------------------------- render */

  function updateScene() {
    var desc;
    if (M) {
      desc = WX.scene.describe(M.heroIcon, M.night, M.twilight);
    } else {
      var h = new Date().getHours();
      desc = WX.scene.describe('partly//', h < 7 || h >= 19, '');
    }
    WX.scene.set(desc);
  }

  function renderAll() {
    M = computeModel();
    document.body.classList.toggle('empty', !S.places.length);
    document.body.classList.toggle('nodata', !M);
    document.body.classList.toggle('failed', !M && !!S.error);
    V.renderPlaces(S);
    V.renderHero(S, M);
    V.renderDays(S, M);
    V.renderHours(S, M);
    V.renderStatus(S);
    V.renderClock(S);
    updateScene();
    WX.nav.restore();
  }

  /* ---------------------------------------------------------------- data */

  function saveCache(place, data) {
    var snap = { icon: data.current.icon, tempC: data.current.tempC, tempF: data.current.tempF, at: data.fetchedAt };
    U.store.set('snap.' + place.id, snap);
    if (U.store.set('cache.' + place.id, data)) return;
    // Storage full: drop other places' caches and try once more.
    U.store.keys('cache.').forEach(function (k) {
      if (k !== 'cache.' + place.id) U.store.remove(k);
    });
    U.store.set('cache.' + place.id, data);
  }

  function refresh(manual) {
    var place = S.places[S.index];
    if (!place) return;
    var seq = ++loadSeq;
    lastAttempt = Date.now();
    S.loading = true;
    if (!S.data) {
      S.error = null;
      renderAll();
    } else {
      V.renderStatus(S);
    }
    WX.weather.load(place, S.settings.source).then(function (data) {
      if (seq !== loadSeq) return;
      S.loading = false;
      S.error = null;
      S.data = data;
      saveCache(place, data);
      renderAll();
      if (manual) U.toast('Forecast updated');
    }, function (err) {
      if (seq !== loadSeq) return;
      S.loading = false;
      S.error = (err && err.message) || 'Something went wrong';
      renderAll();
      if (S.data) U.toast('Could not update, so the saved forecast is shown');
      else if (manual) U.toast(S.error);
    });
  }

  function selectPlace(i) {
    if (i < 0 || i >= S.places.length) return;
    var place = S.places[i];
    loadSeq++; // ignore any load still running for the previous place
    S.index = i;
    S.selectedDay = 0;
    S.heroHour = null;
    S.stripStart = 0;
    S.error = null;
    S.loading = false;
    var cached = U.store.get('cache.' + place.id, null);
    S.data = cached && cached.v === WX.weather.DATA_VERSION && cached.placeId === place.id ? cached : null;
    renderAll();
    if (!S.data || Date.now() - S.data.fetchedAt > STALE_MS) refresh(false);
  }

  function cyclePlace(dir) {
    var n = S.places.length;
    if (n < 2) {
      U.toast(n ? 'Add another place to switch between them' : 'Add a place first');
      return;
    }
    selectPlace((S.index + dir + n) % n);
  }

  function savePlaces() { U.store.set('places', S.places); }

  function placeIndex(id) {
    for (var i = 0; i < S.places.length; i++) if (S.places[i].id === String(id)) return i;
    return -1;
  }

  function addPlace(p) {
    var existing = placeIndex(p.id);
    if (existing >= 0) {
      selectPlace(existing);
      U.toast(p.name + ' is already in your places');
      return;
    }
    if (S.places.length >= MAX_PLACES) {
      U.toast('You can keep up to ' + MAX_PLACES + ' places. Remove one first.');
      return;
    }
    S.places.push({
      id: String(p.id), name: p.name, district: p.district || '', admin: p.admin || '',
      country: p.country || '', cc: p.cc || '', lat: p.lat, lon: p.lon, tz: p.tz || ''
    });
    savePlaces();
    selectPlace(S.places.length - 1);
    U.toast(S.places.length === 1 ? p.name + ' is now your home place' : p.name + ' added');
  }

  function removePlace(i) {
    var p = S.places[i];
    if (!p) return;
    S.places.splice(i, 1);
    U.store.remove('cache.' + p.id);
    U.store.remove('snap.' + p.id);
    savePlaces();
    U.toast(p.name + ' removed');
    if (!S.places.length) {
      loadSeq++;
      S.index = 0;
      S.data = null;
      S.error = null;
      S.loading = false;
      renderAll();
      return;
    }
    if (i === S.index) {
      selectPlace(Math.max(0, i - 1));
    } else {
      if (i < S.index) S.index--;
      renderAll();
    }
  }

  function makeHome(i) {
    if (i <= 0 || i >= S.places.length) return;
    var p = S.places.splice(i, 1)[0];
    S.places.unshift(p);
    if (S.index === i) S.index = 0;
    else if (S.index < i) S.index++;
    savePlaces();
    renderAll();
    U.toast(p.name + ' is now your home place');
  }

  function snapshot(place) {
    var cur = S.places[S.index];
    var snap = cur && cur.id === place.id && S.data ?
      { icon: S.data.current.icon, tempC: S.data.current.tempC, tempF: S.data.current.tempF } :
      U.store.get('snap.' + place.id, null);
    if (!snap) return null;
    return { icon: snap.icon, temp: U.fmtTemp(snap.tempC, snap.tempF, S.settings.tempUnit) };
  }

  function setSetting(key, value) {
    if (!ALLOWED[key] || ALLOWED[key].indexOf(value) < 0) return;
    S.settings[key] = value;
    U.store.set('settings', S.settings);
    if (key === 'effects') WX.scene.setEnabled(value);
    renderAll();
    if (key === 'source') refresh(false);
  }

  function toggleUnits() {
    setSetting('tempUnit', S.settings.tempUnit === 'C' ? 'F' : 'C');
    U.toast('Temperatures in °' + S.settings.tempUnit);
  }

  /* ------------------------------------------------------------- the day */

  function setDay(i) {
    if (!M || !M.days[i] || i === S.selectedDay) return;
    S.selectedDay = i;
    S.heroHour = null;
    S.stripStart = 0;
    M = computeModel();
    V.markSelectedDay(S);
    V.renderHero(S, M);
    V.renderHours(S, M);
  }

  function resetToNow() {
    S.selectedDay = 0;
    S.heroHour = null;
    S.stripStart = 0;
    renderAll();
  }

  /* ---------------------------------------------------------------- input */

  var ACTIONS = {
    add: function () { WX.overlays.search({ first: !S.places.length }); },
    settings: function () { WX.overlays.settings(); },
    places: function () { if (S.places.length) WX.overlays.places(); else ACTIONS.add(); },
    refresh: function () { refresh(true); },
    units: toggleUnits,
    ambient: function () { WX.overlays.ambient(); }
  };

  function onAppClick(e) {
    var t = e.target;
    var act = t.closest('[data-action]');
    if (act) {
      var fn = ACTIONS[act.getAttribute('data-action')];
      if (fn) fn();
      return;
    }
    var chip = t.closest('.chip[data-i]');
    if (chip) {
      selectPlace(+chip.getAttribute('data-i'));
      return;
    }
    var day = t.closest('.day[data-i]');
    if (day) {
      clearTimeout(dayTimer);
      setDay(+day.getAttribute('data-i'));
      // OK on a day drills into its hours
      var cell = $('#hour-track .hour');
      if (cell) WX.nav.focus(cell);
    }
  }

  function showHeroLater() {
    clearTimeout(heroTimer);
    heroTimer = setTimeout(function () { V.renderHero(S, M); }, 70);
  }

  function onNavFocus(e) {
    var el = e.target;
    var pointer = e.detail && e.detail.pointer;
    if (el.classList.contains('day')) {
      var di = +el.getAttribute('data-i');
      clearTimeout(dayTimer);
      if (S.heroHour !== null) { S.heroHour = null; showHeroLater(); }
      dayTimer = setTimeout(function () { setDay(di); }, pointer ? 260 : 150);
    } else if (el.classList.contains('hour')) {
      clearTimeout(dayTimer);
      var hi = +el.getAttribute('data-i');
      V.ensureHourVisible(S, M, hi);
      if (S.heroHour !== hi) { S.heroHour = hi; showHeroLater(); }
    } else {
      clearTimeout(dayTimer);
      if (el.classList.contains('chip')) V.ensureChipVisible(el);
      if (S.heroHour !== null) { S.heroHour = null; showHeroLater(); }
    }
  }

  // BACK on the main screen leaves the app: webOS 6+ asks first, older
  // releases go straight to the home screen. In a desktop browser (no webOS
  // system object) the page stays open.
  function exitApp() {
    var sys = window.webOSSystem || window.PalmSystem;
    if (sys) {
      try {
        if (typeof sys.platformBack === 'function') { sys.platformBack(); return; }
      } catch (e) { /* fall through */ }
      try { window.close(); return; } catch (e2) { /* ignore */ }
    }
    U.toast('Press HOME to leave the app');
  }

  function rootBack() {
    if (S.heroHour !== null || S.selectedDay !== 0) {
      resetToNow();
      var row = $('#day-list .day');
      if (row) WX.nav.focus(row, { silent: true });
      return;
    }
    exitApp();
  }

  // Keyboard stand-ins for the remote's coloured and INFO buttons (R G Y B I).
  var KEY_ALIAS = { 82: 403, 71: 404, 89: 405, 66: 406, 73: 457 };

  function onGlobalKey(e, code) {
    if (WX.nav.depth() > 1) return false;
    if (KEY_ALIAS[code] && !e.ctrlKey && !e.altKey && !e.metaKey) code = KEY_ALIAS[code];
    switch (code) {
      case 403: ACTIONS.places(); return true;   // red
      case 404: ACTIONS.refresh(); return true;  // green
      case 405: toggleUnits(); return true;      // yellow
      case 406: ACTIONS.ambient(); return true;  // blue
      case 33: cyclePlace(1); return true;       // CH+ / Page Up
      case 34: cyclePlace(-1); return true;      // CH- / Page Down
      case 457: ACTIONS.settings(); return true; // INFO
    }
    if (code >= 49 && code <= 57) {              // 1-9 jump to a place
      if (code - 49 < S.places.length) selectPlace(code - 49);
      return true;
    }
    if (code === 48) {                           // 0 = tenth place
      if (S.places.length >= 10) selectPlace(9);
      return true;
    }
    return false;
  }

  function noteActivity() { lastActivity = Date.now(); }

  function defaultRootFocus(root) {
    return root.querySelector('#hero .cta') ||
      root.querySelector('#day-list .day.selected') ||
      root.querySelector('#day-list .day.focusable') ||
      root.querySelector('#places .chip.current') ||
      root.querySelector('.focusable');
  }

  /* --------------------------------------------------------------- timers */

  function minuteTick() {
    if (document.hidden) return;
    var place = S.places[S.index];
    if (place && !S.loading && navigator.onLine !== false) {
      var due = S.error ? Date.now() - lastAttempt > RETRY_MS :
        (!S.data || Date.now() - S.data.fetchedAt > REFRESH_MS);
      if (due) refresh(false);
    }
    var key = place ? U.placeNow(place, S.data).hourKey : '';
    if (key !== lastHourKey) {
      lastHourKey = key;
      if (M) renderAll();
    } else if (M) {
      M = computeModel();
      updateScene();
      V.renderStatus(S);
    }
    if (S.settings.ambient > 0 && !WX.overlays.isOpen() && Date.now() - lastActivity > S.settings.ambient * 60000) {
      WX.overlays.ambient();
    }
  }

  // Nudge the whole layout a few pixels now and then (OLED care).
  function shiftPixels() {
    var dx = (Math.random() * 1.2 - 0.6).toFixed(2), dy = (Math.random() * 1.2 - 0.6).toFixed(2);
    $('#app').style.transform = 'translate(' + dx + 'rem,' + dy + 'rem)';
  }

  function onVisible() {
    V.renderClock(S);
    if (S.places.length && (!S.data || Date.now() - S.data.fetchedAt > STALE_MS)) refresh(false);
    else if (M) renderAll();
  }

  /* ----------------------------------------------------------------- boot */

  function boot() {
    $('#btn-settings').innerHTML = WX.icons.glyph('gear');
    WX.scene.init(S.settings.effects);
    WX.nav.init({ onRootBack: rootBack, onKey: onGlobalKey, onActivity: noteActivity });
    WX.nav.setRoot($('#app'), { defaultFocus: defaultRootFocus });

    $('#app').addEventListener('click', onAppClick, false);
    $('#app').addEventListener('navfocus', onNavFocus, false);

    document.addEventListener('visibilitychange', function () {
      WX.scene.setVisible(!document.hidden);
      if (!document.hidden) onVisible();
    }, true);
    document.addEventListener('webOSRelaunch', onVisible, true);
    window.addEventListener('online', function () { if (S.error) refresh(false); }, false);

    if (S.places.length) selectPlace(0);
    else renderAll();

    setInterval(function () { V.renderClock(S); }, 1000);
    setInterval(minuteTick, 30000);
    setInterval(shiftPixels, 3 * 60 * 1000);

    document.body.classList.remove('booting');
    if (!S.places.length) setTimeout(function () { if (!S.places.length) ACTIONS.add(); }, 700);
  }

  WX.app = {
    version: VERSION,
    model: function () { return M; },
    addPlace: addPlace,
    removePlace: removePlace,
    makeHome: makeHome,
    selectPlace: selectPlace,
    placeIndex: placeIndex,
    snapshot: snapshot,
    setSetting: setSetting,
    refresh: refresh,
    overlayClosed: function () { noteActivity(); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, false);
  else boot();
})(window.WX);
