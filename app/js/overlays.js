/*
 * Overlays: place search with an on-screen keyboard, the saved places
 * manager, settings and the ambient (screensaver-style) view. Each overlay
 * is a navigation layer, so BACK closes it and focus returns to where it was.
 */
(function (WX) {
  'use strict';

  var U = WX.util;
  var $ = U.$, esc = U.esc;
  var glyph = function (n, c, s) { return WX.icons.glyph(n, c, s); };

  var openLayers = [];

  function footHints(items) {
    return '<div class="sheet-foot">' + items.map(function (it) {
      return '<span class="hint"><b class="' + (it[2] || '') + '">' + it[0] + '</b>' + it[1] + '</span>';
    }).join('') + '</div>';
  }

  function layer(name, html, opts) {
    opts = opts || {};
    var el = document.createElement('div');
    el.className = 'layer layer-' + name;
    el.innerHTML = html;
    $('#layers').appendChild(el);
    void el.offsetWidth;
    el.classList.add('show');
    var api = { el: el, name: name, closed: false };
    api.close = function () {
      if (api.closed) return;
      api.closed = true;
      if (opts.onClose) opts.onClose();
      WX.nav.popLayer(el);
      el.classList.remove('show');
      var i = openLayers.indexOf(api);
      if (i >= 0) openLayers.splice(i, 1);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
      if (WX.app) WX.app.overlayClosed(name);
    };
    openLayers.push(api);
    WX.nav.pushLayer(el, { defaultFocus: opts.defaultFocus, onBack: opts.onBack, onKey: opts.onKey, close: api.close });
    return api;
  }

  function find(name) {
    for (var i = 0; i < openLayers.length; i++) if (openLayers[i].name === name) return openLayers[i];
    return null;
  }

  /* --------------------------------------------------------------- search */

  var KEY_ROWS = [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    ['H', 'I', 'J', 'K', 'L', 'M', 'N'],
    ['O', 'P', 'Q', 'R', 'S', 'T', 'U'],
    ['V', 'W', 'X', 'Y', 'Z', '-', '\''],
    ['1', '2', '3', '4', '5', '6', '7'],
    ['8', '9', '0', ',', '.', '(', ')']
  ];

  var SUGGESTIONS = {
    GB: ['London', 'Manchester', 'Birmingham', 'Glasgow', 'Edinburgh', 'Cardiff', 'Belfast', 'Bristol'],
    IE: ['Dublin', 'Cork', 'Galway', 'Limerick', 'Belfast', 'London', 'Paris', 'New York'],
    US: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Miami', 'Seattle', 'Denver', 'Boston'],
    CA: ['Toronto', 'Montreal', 'Vancouver', 'Calgary', 'Ottawa', 'Edmonton', 'Winnipeg', 'Halifax'],
    AU: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra', 'Hobart', 'Darwin'],
    DE: ['Berlin', 'Hamburg', 'Munich', 'Cologne', 'Frankfurt', 'Stuttgart', 'Dresden', 'Leipzig'],
    FR: ['Paris', 'Marseille', 'Lyon', 'Toulouse', 'Nice', 'Bordeaux', 'Lille', 'Strasbourg'],
    ALL: ['London', 'Paris', 'New York', 'Berlin', 'Madrid', 'Rome', 'Tokyo', 'Sydney']
  };

  function suggestionList() {
    var m = /-([A-Z]{2})$/i.exec(U.LANG);
    var cc = m ? m[1].toUpperCase() : '';
    return SUGGESTIONS[cc] || SUGGESTIONS.ALL;
  }

  function search(opts) {
    opts = opts || {};
    var existing = find('search');
    if (existing) return existing;

    var query = '';
    var results = [];
    var status = 'idle';
    var seq = 0;
    var timer = 0;
    var focusFirstResult = false;

    var keys = KEY_ROWS.map(function (row) {
      return '<div class="kb-row">' + row.map(function (k) {
        return '<div class="key focusable" data-k="' + esc(k) + '" data-key="k-' + esc(k) + '">' + esc(k) + '</div>';
      }).join('') + '</div>';
    }).join('') +
      '<div class="kb-row">' +
      '<div class="key wide focusable" data-k="space" data-key="k-space">Space</div>' +
      '<div class="key wide focusable" data-k="del" data-key="k-del">' + glyph('backspace') + '<span>Delete</span></div>' +
      '<div class="key wide focusable" data-k="clear" data-key="k-clear">Clear</div>' +
      '</div>';

    var html =
      '<div class="sheet search-sheet">' +
        '<div class="sheet-head"><h2>' + (opts.first ? 'Where are you?' : 'Add a place') + '</h2>' +
        '<p>' + (opts.first ? 'Find your town or city to get started.' : 'Search for a town or city anywhere in the world.') + '</p></div>' +
        '<div class="search-body">' +
          '<div class="kb-col">' +
            '<div class="query">' + glyph('search', 'q-icon') + '<span class="q-text"></span><span class="caret"></span>' +
            '<span class="q-hint">Type a place name</span></div>' +
            '<div class="kb">' + keys + '</div>' +
          '</div>' +
          '<div class="res-col"><div class="res-title"></div><div class="results" data-nav-group data-nav-axis="y" data-nav-remember></div>' +
          '<div class="res-status"></div></div>' +
        '</div>' +
        footHints([['OK', 'Select'], ['BACK', 'Close'], ['0-9', 'Type with the remote']]) +
      '</div>';

    var L = layer('search', html, {
      defaultFocus: '.key[data-k="A"]',
      onKey: function (e, code) {
        if (code === 8 && query) { edit('del'); return true; }
        var ch = e.key;
        if (ch && ch.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /[A-Za-z0-9 ,.'()\-]/.test(ch)) {
          edit(ch === ' ' ? 'space' : ch.toUpperCase());
          return true;
        }
        return false;
      },
      onClose: function () { clearTimeout(timer); seq++; }
    });

    var qText = L.el.querySelector('.q-text');
    var qHint = L.el.querySelector('.q-hint');
    var resBox = L.el.querySelector('.results');
    var resTitle = L.el.querySelector('.res-title');
    var resStatus = L.el.querySelector('.res-status');

    function shownQuery() { return U.titleCase(query); }

    function renderQuery() {
      qText.textContent = shownQuery();
      qHint.style.display = query ? 'none' : '';
    }

    function renderResults() {
      var q = query.trim();
      if (q.length < 2) {
        resTitle.textContent = 'Popular places';
        resStatus.textContent = q.length === 1 ? 'Keep typing…' : '';
        resBox.innerHTML = suggestionList().map(function (name, i) {
          return '<div class="result suggestion focusable" data-s="' + esc(name) + '" data-key="s-' + i + '">' +
            '<div class="r-name">' + glyph('search', 'r-icon') + esc(name) + '</div></div>';
        }).join('');
      } else if (status === 'loading') {
        resTitle.textContent = 'Results';
        resBox.innerHTML = '';
        resStatus.innerHTML = '<span class="spinner"></span>Searching…';
      } else if (status === 'error') {
        resTitle.textContent = 'Results';
        resBox.innerHTML = '';
        resStatus.textContent = 'Search is not available right now. Check the internet connection and try again.';
      } else if (!results.length) {
        resTitle.textContent = 'Results';
        resBox.innerHTML = '';
        resStatus.textContent = 'No places found for “' + shownQuery() + '”';
      } else {
        resTitle.textContent = 'Results';
        resStatus.textContent = '';
        resBox.innerHTML = results.map(function (r, i) {
          var saved = WX.app.placeIndex(r.id) >= 0;
          return '<div class="result focusable" data-i="' + i + '" data-key="r-' + esc(r.id) + '">' +
            '<div class="r-name">' + esc(r.name) + (saved ? '<span class="r-tag">Saved</span>' : '') + '</div>' +
            '<div class="r-sub">' + esc(WX.weather.subtitle(r)) + '</div></div>';
        }).join('');
      }
      WX.nav.restore();
      if (focusFirstResult && results.length && status === 'done') {
        focusFirstResult = false;
        WX.nav.focus(resBox.querySelector('.result'));
      }
    }

    function runSearch() {
      clearTimeout(timer);
      var q = shownQuery().trim();
      if (q.length < 2) { status = 'idle'; results = []; renderResults(); return; }
      var mine = ++seq;
      status = 'loading';
      renderResults();
      WX.weather.search(q).then(function (list) {
        if (mine !== seq) return;
        results = list;
        status = 'done';
        renderResults();
      }, function () {
        if (mine !== seq) return;
        results = [];
        status = 'error';
        renderResults();
      });
    }

    function edit(k) {
      if (k === 'space') { if (query && query.slice(-1) !== ' ') query += ' '; }
      else if (k === 'del') query = query.slice(0, -1);
      else if (k === 'clear') query = '';
      else if (query.length < 40) query += k;
      renderQuery();
      clearTimeout(timer);
      if (query.trim().length < 2) {
        seq++;
        status = 'idle';
        results = [];
        renderResults();
      } else {
        timer = setTimeout(runSearch, 450);
      }
    }

    function choose(place) {
      L.close();
      WX.app.addPlace(place);
      if (opts.onPicked) opts.onPicked(place);
    }

    L.el.addEventListener('click', function (e) {
      var key = e.target.closest('.key');
      if (key) { edit(key.getAttribute('data-k')); return; }
      var sug = e.target.closest('.suggestion');
      if (sug) {
        query = sug.getAttribute('data-s').toUpperCase();
        focusFirstResult = true;
        renderQuery();
        runSearch();
        return;
      }
      var res = e.target.closest('.result[data-i]');
      if (res && results[+res.getAttribute('data-i')]) choose(results[+res.getAttribute('data-i')]);
    });

    renderQuery();
    renderResults();
    return L;
  }

  /* --------------------------------------------------------------- places */

  function places() {
    var existing = find('places');
    if (existing) return existing;
    var confirmTimer = 0;

    var html =
      '<div class="sheet places-sheet">' +
        '<div class="sheet-head"><h2>Your places</h2>' +
        '<p>Your home place opens when the app starts. CH +/− or the number keys switch places.</p></div>' +
        '<div class="place-rows"></div>' +
        footHints([['OK', 'Show forecast'], ['BACK', 'Close']]) +
      '</div>';

    var L = layer('places', html, {
      defaultFocus: function (root) {
        return root.querySelector('.place-row.current .pr-main') || root.querySelector('.focusable');
      },
      onClose: function () { clearTimeout(confirmTimer); }
    });
    var rows = L.el.querySelector('.place-rows');

    // The list can be taller than the sheet: keep the focused row in view.
    function keepVisible(el) {
      var row = el && el.closest ? el.closest('.place-row') : null;
      if (!row || !rows.contains(row)) return;
      var top = row.offsetTop - rows.offsetTop, bottom = top + row.offsetHeight;
      if (top < rows.scrollTop) rows.scrollTop = top;
      else if (bottom > rows.scrollTop + rows.clientHeight) rows.scrollTop = bottom - rows.clientHeight;
    }
    L.el.addEventListener('navfocus', function (e) { keepVisible(e.target); });

    function render() {
      var S = WX.state;
      rows.innerHTML = S.places.map(function (p, i) {
        var snap = WX.app.snapshot(p);
        return '<div class="place-row' + (i === S.index ? ' current' : '') + '">' +
          '<div class="pr-main focusable" data-act="open" data-i="' + i + '" data-key="pm-' + esc(p.id) + '">' +
            '<div class="pr-icon">' + (snap ? WX.icons.svg(snap.icon) : '') + '</div>' +
            '<div class="pr-text"><div class="pr-name">' + esc(p.name) +
              (i === 0 ? '<span class="r-tag home">' + glyph('home') + 'Home</span>' : '') + '</div>' +
              '<div class="pr-sub">' + esc(WX.weather.subtitle(p)) + '</div></div>' +
            '<div class="pr-temp">' + (snap ? esc(snap.temp) : '') + '</div>' +
          '</div>' +
          (i === 0 ? '<div class="pr-btn placeholder"></div>' :
            '<div class="pr-btn focusable" data-act="home" data-i="' + i + '" data-key="ph-' + esc(p.id) + '">' + glyph('home') + '<span>Make home</span></div>') +
          '<div class="pr-btn danger focusable" data-act="remove" data-i="' + i + '" data-key="px-' + esc(p.id) + '">' + glyph('close') + '<span>Remove</span></div>' +
          '</div>';
      }).join('') +
        '<div class="place-row add-row"><div class="pr-add focusable" data-act="add" data-key="p-add">' + glyph('plus') + '<span>Add a place</span></div></div>';
      WX.nav.restore();
      keepVisible(WX.nav.current());
    }

    L.el.addEventListener('click', function (e) {
      var el = e.target.closest('[data-act]');
      if (!el) return;
      var act = el.getAttribute('data-act');
      var i = +el.getAttribute('data-i');
      if (act === 'open') {
        L.close();
        WX.app.selectPlace(i);
      } else if (act === 'home') {
        WX.app.makeHome(i);
        render();
        WX.nav.focus(L.el.querySelector('.pr-main'));
      } else if (act === 'remove') {
        if (!el.classList.contains('confirm')) {
          U.$$('.pr-btn.confirm', L.el).forEach(function (b) {
            b.classList.remove('confirm');
            b.querySelector('span').textContent = 'Remove';
          });
          el.classList.add('confirm');
          el.querySelector('span').textContent = 'OK to remove';
          clearTimeout(confirmTimer);
          confirmTimer = setTimeout(function () {
            el.classList.remove('confirm');
            el.querySelector('span').textContent = 'Remove';
          }, 4000);
          return;
        }
        clearTimeout(confirmTimer);
        WX.app.removePlace(i);
        if (!WX.state.places.length) { L.close(); return; }
        render();
      } else if (act === 'add') {
        search({ onPicked: function () { L.close(); } });
      }
    });

    render();
    return L;
  }

  /* ------------------------------------------------------------- settings */

  var SETTINGS = [
    { key: 'tempUnit', label: 'Temperature', options: [['C', '°C  Celsius'], ['F', '°F  Fahrenheit']] },
    { key: 'windUnit', label: 'Wind speed', options: [['mph', 'mph'], ['kph', 'km/h'], ['ms', 'm/s']] },
    { key: 'clock24', label: 'Clock', options: [[true, '24-hour'], [false, '12-hour']] },
    { key: 'effects', label: 'Animated sky', hint: 'Turn off if the TV feels slow', options: [[true, 'On'], [false, 'Off']] },
    { key: 'source', label: 'Forecast source', hint: 'The other source is used if this one fails',
      options: [['bbc', 'BBC Weather'], ['openmeteo', 'Open-Meteo']] },
    { key: 'ambient', label: 'Ambient mode', hint: 'A clock-and-weather screen when the remote is idle',
      options: [[0, 'Off'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [30, 'After 30 minutes']] }
  ];

  function settings() {
    var existing = find('settings');
    if (existing) return existing;

    var rowsHtml = SETTINGS.map(function (s) {
      return '<div class="set-row focusable" data-s="' + s.key + '" data-key="set-' + s.key + '">' +
        '<div class="set-label">' + esc(s.label) + (s.hint ? '<small>' + esc(s.hint) + '</small>' : '') + '</div>' +
        '<div class="set-value">' + glyph('chevronLeft', 'chev') + '<span></span>' + glyph('chevronRight', 'chev') + '</div></div>';
    }).join('');

    var version = WX.app ? WX.app.version : '';
    var html =
      '<div class="sheet settings-sheet">' +
        '<div class="sheet-head"><h2>Settings</h2></div>' +
        '<div class="set-rows">' + rowsHtml + '</div>' +
        '<div class="about">Weather ' + esc(version) + ' for LG webOS TV. Forecasts by BBC Weather, with ' +
        'Open-Meteo.com (CC BY 4.0) as the backup source. Place search by Open-Meteo using GeoNames data. ' +
        'Unofficial app, not affiliated with the BBC or LG.</div>' +
        footHints([['◀ ▶', 'Change'], ['BACK', 'Close']]) +
      '</div>';

    var L = layer('settings', html, {
      defaultFocus: '.set-row',
      onKey: function (e, code) {
        var cur = WX.nav.current();
        if ((code === 37 || code === 39) && cur && cur.classList.contains('set-row')) {
          step(cur, code === 39 ? 1 : -1);
          return true;
        }
        return false;
      }
    });

    function spec(key) {
      for (var i = 0; i < SETTINGS.length; i++) if (SETTINGS[i].key === key) return SETTINGS[i];
      return null;
    }

    function renderValues() {
      U.$$('.set-row', L.el).forEach(function (row) {
        var s = spec(row.getAttribute('data-s'));
        var value = WX.state.settings[s.key];
        var label = s.options[0][1];
        s.options.forEach(function (o) { if (o[0] === value) label = o[1]; });
        row.querySelector('.set-value span').textContent = label;
      });
    }

    function step(row, dir) {
      var s = spec(row.getAttribute('data-s'));
      var value = WX.state.settings[s.key];
      var idx = 0;
      s.options.forEach(function (o, i) { if (o[0] === value) idx = i; });
      var next = s.options[(idx + dir + s.options.length) % s.options.length][0];
      WX.app.setSetting(s.key, next);
      renderValues();
    }

    L.el.addEventListener('click', function (e) {
      var row = e.target.closest('.set-row');
      if (!row) return;
      var chev = e.target.closest('.chev');
      step(row, chev && chev === row.querySelector('.chev') ? -1 : 1);
    });

    renderValues();
    return L;
  }

  /* -------------------------------------------------------------- ambient */

  function ambient() {
    var existing = find('ambient');
    if (existing) return existing;
    var tick = 0, drift = 0, armed = false;

    var html = '<div class="amb"><div class="amb-time"></div><div class="amb-date"></div>' +
      '<div class="amb-wx"><div class="amb-icon"></div><div class="amb-temp"></div>' +
      '<div class="amb-text"><div class="amb-cond"></div><div class="amb-place"></div></div></div></div>';

    function onMove() { if (armed) L.close(); }

    var L = layer('ambient', html, {
      onKey: function () { L.close(); return true; },
      onClose: function () {
        clearInterval(tick);
        clearInterval(drift);
        document.removeEventListener('mousemove', onMove, true);
        document.body.classList.remove('ambient-on');
      }
    });
    var box = L.el.querySelector('.amb');
    var lastIcon = '';

    function update() {
      var S = WX.state;
      var now = new Date();
      box.querySelector('.amb-time').textContent = U.fmtClock(now, S.settings.clock24);
      box.querySelector('.amb-date').textContent = U.fmtDateLong(now.getFullYear() + '-' + U.pad2(now.getMonth() + 1) + '-' + U.pad2(now.getDate()));
      var M = WX.app.model();
      var place = S.places[S.index];
      if (M && place) {
        if (M.heroIcon !== lastIcon) {
          lastIcon = M.heroIcon;
          box.querySelector('.amb-icon').innerHTML = WX.icons.svg(M.heroIcon, { anim: true });
        }
        box.querySelector('.amb-temp').textContent = U.fmtTemp(M.current.tempC, M.current.tempF, S.settings.tempUnit);
        box.querySelector('.amb-cond').textContent = M.current.text || '';
        box.querySelector('.amb-place').textContent = place.name;
      }
    }

    function move() {
      box.style.left = (6 + Math.random() * 44).toFixed(1) + '%';
      box.style.top = (8 + Math.random() * 40).toFixed(1) + '%';
    }

    document.body.classList.add('ambient-on');
    update();
    move();
    tick = setInterval(update, 1000);
    drift = setInterval(move, 40000);
    setTimeout(function () { armed = true; }, 1500);
    document.addEventListener('mousemove', onMove, true);
    L.el.addEventListener('click', function () { L.close(); });
    return L;
  }

  WX.overlays = {
    search: search,
    places: places,
    settings: settings,
    ambient: ambient,
    isOpen: function (name) { return name ? !!find(name) : openLayers.length > 0; },
    closeAll: function () { openLayers.slice().reverse().forEach(function (l) { l.close(); }); }
  };
})(window.WX);
