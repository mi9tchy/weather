/*
 * Animated sky behind the UI: gradient per condition and time of day, soft
 * drifting clouds (CSS transforms only) and a small canvas for rain, snow,
 * hail and stars. The canvas renders at half resolution and ~30 fps so it
 * stays light on older TV chipsets; it stops entirely when nothing moves,
 * when the app is hidden, or when the user turns animations off.
 */
(function (WX) {
  'use strict';

  var $ = WX.util.$;

  var SKY = {
    'clear-day': 'linear-gradient(180deg, #0f4fb4 0%, #2a78d6 48%, #6fb0ef 100%)',
    'partly-day': 'linear-gradient(180deg, #1d58a4 0%, #4884c6 50%, #93bde6 100%)',
    'cloudy-day': 'linear-gradient(180deg, #3d597e 0%, #6783a6 52%, #a1b4ca 100%)',
    'overcast-day': 'linear-gradient(180deg, #434e5e 0%, #65707f 55%, #8e98a5 100%)',
    'rain-day': 'linear-gradient(180deg, #29384b 0%, #43586f 55%, #687c92 100%)',
    'snow-day': 'linear-gradient(180deg, #5b6e87 0%, #8396af 55%, #b6c5d6 100%)',
    'fog-day': 'linear-gradient(180deg, #6a7684 0%, #8e99a5 52%, #b7bfc8 100%)',
    'storm-day': 'linear-gradient(180deg, #1c1932 0%, #322f4e 52%, #504b6a 100%)',
    'clear-night': 'linear-gradient(180deg, #030817 0%, #0a1736 50%, #1a2e5c 100%)',
    'partly-night': 'linear-gradient(180deg, #060c20 0%, #111e40 50%, #23355d 100%)',
    'cloudy-night': 'linear-gradient(180deg, #0d1221 0%, #192135 52%, #2b354e 100%)',
    'overcast-night': 'linear-gradient(180deg, #0c1018 0%, #171d2a 52%, #272f40 100%)',
    'rain-night': 'linear-gradient(180deg, #090e19 0%, #141c2b 52%, #232e41 100%)',
    'snow-night': 'linear-gradient(180deg, #131a2a 0%, #232f48 52%, #3b4763 100%)',
    'fog-night': 'linear-gradient(180deg, #161a22 0%, #242a35 52%, #39404d 100%)',
    'storm-night': 'linear-gradient(180deg, #0a0815 0%, #19152f 52%, #2b2647 100%)',
    'dawn': 'linear-gradient(180deg, #1a2a5c 0%, #4f4a8a 42%, #c9807f 76%, #f1bd7e 100%)',
    'dusk': 'linear-gradient(180deg, #121b46 0%, #46387a 42%, #c06a6e 76%, #eea463 100%)'
  };

  var CLOUD_COUNT = { clear: 0, partly: 3, cloudy: 5, overcast: 7, rain: 6, snow: 5, storm: 7, fog: 0 };

  function cloudColor(base, night) {
    if (base === 'storm') return ['rgba(18,16,34,.58)', 'rgba(18,16,34,.24)', 'rgba(18,16,34,0)'];
    if (night) return ['rgba(150,165,205,.15)', 'rgba(130,145,190,.06)', 'rgba(130,145,190,0)'];
    if (base === 'overcast' || base === 'rain') return ['rgba(196,204,216,.42)', 'rgba(176,186,200,.17)', 'rgba(176,186,200,0)'];
    if (base === 'cloudy') return ['rgba(240,244,250,.48)', 'rgba(226,233,243,.19)', 'rgba(226,233,243,0)'];
    return ['rgba(255,255,255,.55)', 'rgba(255,255,255,.22)', 'rgba(255,255,255,0)'];
  }

  var RES = 0.5;
  var els = {};
  var ctx = null, W = 1, H = 1;
  var key = '', layerOn = 0;
  var desc = { base: 'clear', precip: '', thunder: false, night: true };
  var enabled = true, visible = true, running = false;
  var raf = 0, lastT = 0, flashTimer = 0;
  var drops = [], flakes = [], hail = [], stars = [];

  // Small deterministic RNG so a scene keeps the same cloud layout.
  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }

  function hash(str) {
    var h = 7;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 1000003;
    return h + 1;
  }

  // Turn an icon key into a scene description.
  function describe(iconKey, night, twilight) {
    var p = WX.icons.parse(iconKey);
    var base;
    if (p.thunder) base = 'storm';
    else if (p.precip === 'snow' || p.precip === 'heavysnow') base = 'snow';
    else if (p.precip) base = 'rain';
    else if (p.sky === 'fog' || p.sky === 'haze') base = 'fog';
    else if (p.sky === 'overcast' || p.sky === 'cloudy' || p.sky === 'partly') base = p.sky;
    else base = 'clear';
    var k = base + (night ? '-night' : '-day');
    if (twilight && (base === 'clear' || base === 'partly')) k = twilight;
    return { key: k, base: base, precip: p.precip, thunder: p.thunder, night: !!night, twilight: twilight || '' };
  }

  function buildClouds() {
    var n = CLOUD_COUNT[desc.base] || 0;
    var color = cloudColor(desc.base, desc.night);
    var rand = rng(hash(desc.key));
    var html = '';
    for (var i = 0; i < n; i++) {
      var w = 48 + rand() * 46;
      var h = w * (0.5 + rand() * 0.25);
      var left = -18 + rand() * 92;
      var topPct = -10 + rand() * (desc.base === 'partly' ? 30 : 46);
      var dur = 70 + rand() * 90;
      html += '<div class="cloud" style="width:' + w.toFixed(1) + '%;height:' + h.toFixed(1) + '%;left:' + left.toFixed(1) +
        '%;top:' + topPct.toFixed(1) + '%;background:radial-gradient(ellipse at center,' + color[0] + ' 0%,' + color[1] + ' 42%,' +
        color[2] + ' 70%);animation-duration:' + dur.toFixed(0) + 's;animation-delay:-' + (rand() * dur).toFixed(0) + 's"></div>';
    }
    if (desc.base === 'fog') {
      var fog = desc.night ? 'rgba(170,180,195,.16)' : 'rgba(235,238,242,.34)';
      [30, 52, 72].forEach(function (y, j) {
        html += '<div class="fogband" style="top:' + y + '%;animation-duration:' + (60 + j * 25) + 's;animation-delay:-' + (j * 17) +
          's;background:linear-gradient(180deg,rgba(0,0,0,0) 0%,' + fog + ' 50%,rgba(0,0,0,0) 100%)"></div>';
      });
    }
    els.clouds.innerHTML = html;
  }

  function setGlow() {
    var cls = '';
    if (desc.key === 'dawn' || desc.key === 'dusk') cls = 'twilight';
    else if (desc.base === 'clear' || desc.base === 'partly') cls = desc.night ? 'moon' : 'sun';
    els.glow.className = cls;
  }

  /* ------------------------------------------------------------ particles */

  function addDrops(n, speed, len, far) {
    for (var i = 0; i < n; i++) {
      drops.push({
        x: Math.random() * W, y: Math.random() * H,
        v: (520 + Math.random() * 260) * speed * RES,
        len: len * (0.7 + Math.random() * 0.6) * RES * 2,
        far: Math.random() < far
      });
    }
  }

  function addFlakes(n, speed) {
    for (var i = 0; i < n; i++) {
      flakes.push({
        x: Math.random() * W, y: Math.random() * H,
        v: (34 + Math.random() * 40) * speed * RES * 2,
        r: (0.8 + Math.random() * 1.8) * RES * 2,
        sway: 10 + Math.random() * 22,
        phase: Math.random() * 6.28
      });
    }
  }

  function addHail(n) {
    for (var i = 0; i < n; i++) {
      hail.push({ x: Math.random() * W, y: Math.random() * H, v: (700 + Math.random() * 300) * RES, r: 1.4 + Math.random() });
    }
  }

  function addStars(n) {
    var rand = rng(97);
    for (var i = 0; i < n; i++) {
      stars.push({
        x: rand() * W, y: rand() * H * 0.62,
        s: rand() < 0.15 ? 1.6 : 1,
        a: 0.35 + rand() * 0.55,
        tw: 0.4 + rand() * 1.6,
        phase: rand() * 6.28
      });
    }
  }

  function rebuildParticles() {
    drops = []; flakes = []; hail = []; stars = [];
    if (!enabled) return;
    var area = Math.max(0.4, (W * H) / (960 * 540));
    var n = function (k) { return Math.round(k * area); };
    switch (desc.precip) {
      case 'drizzle': addDrops(n(80), 0.6, 5, 0.6); break;
      case 'rain': addDrops(n(120), 1, 10, 0.5); break;
      case 'heavy': addDrops(n(200), 1.3, 14, 0.45); break;
      case 'sleet': addDrops(n(70), 0.9, 8, 0.5); addFlakes(n(45), 0.8); break;
      case 'hail': addDrops(n(50), 1, 8, 0.5); addHail(n(55)); break;
      case 'snow': addFlakes(n(85), 1); break;
      case 'heavysnow': addFlakes(n(160), 1.3); break;
    }
    if (desc.thunder && !desc.precip) addDrops(n(130), 1.2, 12, 0.5);
    if (desc.night && (desc.base === 'clear' || desc.base === 'partly')) addStars(n(desc.base === 'clear' ? 120 : 60));
  }

  function drawDrops(dt) {
    var slant = 0.14;
    for (var pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? 'rgba(215,230,255,.55)' : 'rgba(190,210,240,.26)';
      ctx.lineWidth = pass ? 1.1 : 0.8;
      ctx.beginPath();
      for (var i = 0; i < drops.length; i++) {
        var d = drops[i];
        if (d.far !== !pass) continue;
        var v = d.far ? d.v * 0.7 : d.v;
        d.y += v * dt;
        d.x -= v * slant * dt;
        if (d.y - d.len > H) { d.y = -Math.random() * 40; d.x = Math.random() * (W + 60); }
        if (d.x < -20) d.x += W + 40;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.len * slant, d.y - d.len);
      }
      ctx.stroke();
    }
  }

  function drawFlakes(dt, t) {
    ctx.fillStyle = 'rgba(255,255,255,.82)';
    ctx.beginPath();
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.v * dt;
      f.x += Math.sin(t / 1400 + f.phase) * f.sway * dt * RES;
      if (f.y - f.r > H) { f.y = -f.r - Math.random() * 20; f.x = Math.random() * W; }
      if (f.x < -10) f.x += W + 20;
      if (f.x > W + 10) f.x -= W + 20;
      ctx.moveTo(f.x + f.r, f.y);
      ctx.arc(f.x, f.y, f.r, 0, 6.2832);
    }
    ctx.fill();
  }

  function drawHail(dt) {
    ctx.fillStyle = 'rgba(235,245,255,.8)';
    ctx.beginPath();
    for (var i = 0; i < hail.length; i++) {
      var h = hail[i];
      h.y += h.v * dt;
      h.x -= h.v * 0.08 * dt;
      if (h.y > H + 4) { h.y = -4 - Math.random() * 30; h.x = Math.random() * (W + 40); }
      ctx.moveTo(h.x + h.r, h.y);
      ctx.arc(h.x, h.y, h.r, 0, 6.2832);
    }
    ctx.fill();
  }

  function drawStars(t) {
    ctx.fillStyle = '#fff';
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      ctx.globalAlpha = Math.max(0, Math.min(1, s.a + Math.sin(t / 1000 * s.tw + s.phase) * 0.3));
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (lastT && t - lastT < 30) return;
    var dt = lastT ? Math.min(t - lastT, 70) / 1000 : 0.016;
    lastT = t;
    ctx.clearRect(0, 0, W, H);
    if (stars.length) drawStars(t);
    if (drops.length) drawDrops(dt);
    if (flakes.length) drawFlakes(dt, t);
    if (hail.length) drawHail(dt);
  }

  function updateLoop() {
    var need = enabled && visible && (drops.length || flakes.length || hail.length || stars.length);
    if (need && !running) {
      running = true;
      lastT = 0;
      raf = requestAnimationFrame(frame);
    } else if (!need && running) {
      cancelAnimationFrame(raf);
      running = false;
    }
    if (!need && ctx) ctx.clearRect(0, 0, W, H);
  }

  function scheduleFlash() {
    clearTimeout(flashTimer);
    if (!desc.thunder || !enabled || !visible) return;
    flashTimer = setTimeout(function () {
      els.flash.classList.remove('go');
      void els.flash.offsetWidth;
      els.flash.classList.add('go');
      scheduleFlash();
    }, 5000 + Math.random() * 9000);
  }

  function resize() {
    W = Math.max(1, Math.round(window.innerWidth * RES));
    H = Math.max(1, Math.round(window.innerHeight * RES));
    els.canvas.width = W;
    els.canvas.height = H;
    rebuildParticles();
    updateLoop();
  }

  /* ----------------------------------------------------------------- API */

  function init(on) {
    els.sky = $('#sky');
    els.a = $('#sky-a');
    els.b = $('#sky-b');
    els.glow = $('#glow');
    els.clouds = $('#clouds');
    els.canvas = $('#fx');
    els.flash = $('#flash');
    ctx = els.canvas.getContext('2d');
    enabled = on !== false;
    els.sky.classList.toggle('fx-anim', enabled);
    window.addEventListener('resize', resize, false);
    resize();
  }

  function set(next) {
    var changed = next.key !== key;
    var detailChanged = next.precip !== desc.precip || next.thunder !== desc.thunder || next.night !== desc.night || next.base !== desc.base;
    desc = next;
    if (changed) {
      key = next.key;
      var show = layerOn ? els.a : els.b;
      var hide = layerOn ? els.b : els.a;
      show.style.backgroundImage = SKY[key] || SKY['clear-night'];
      show.classList.add('on');
      hide.classList.remove('on');
      layerOn = 1 - layerOn;
      buildClouds();
      setGlow();
    }
    if (changed || detailChanged) rebuildParticles();
    updateLoop();
    scheduleFlash();
  }

  function setEnabled(on) {
    enabled = !!on;
    els.sky.classList.toggle('fx-anim', enabled);
    rebuildParticles();
    updateLoop();
    scheduleFlash();
  }

  function setVisible(on) {
    visible = !!on;
    updateLoop();
    scheduleFlash();
  }

  WX.scene = { init: init, set: set, describe: describe, setEnabled: setEnabled, setVisible: setVisible };
})(window.WX);
