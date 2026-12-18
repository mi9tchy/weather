/*
 * Remote-control navigation (5-way keys + Magic Remote pointer).
 *
 * Elements with class "focusable" can take focus; the focused one gets the
 * class "focused". DOM focus is not used, so the TV never scrolls on its own.
 *
 * Containers can steer movement:
 *   data-nav-group          marks a group of focusables
 *   data-nav-axis="x|y"     arrows along this axis step through the group in order
 *   data-nav-remember       re-entering the group restores its last focused item
 *   data-nav-clip           children outside this box are skipped by spatial search
 *   data-nav-up|down|left|right="<selector>|none"   explicit target
 *
 * Layers (overlays) stack: only the top layer receives keys and focus.
 */
(function (WX) {
  'use strict';

  var $$ = WX.util.$$;
  var KEY_DIR = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
  var BACK_KEYS = { 461: 1, 27: 1, 8: 1, 10009: 1 };

  var layers = [];
  var current = null;
  var hooks = {};
  var pointer = false;
  var lastKeyActivate = { el: null, t: 0 };
  var lastClick = { el: null, t: 0 };
  var wheelLock = false;

  function top() { return layers[layers.length - 1]; }

  function isShown(el) {
    return !!el && el.getClientRects().length > 0 && !el.classList.contains('disabled');
  }

  function focusables(root) {
    return $$('.focusable', root).filter(isShown);
  }

  function inView(el) {
    var r = el.getBoundingClientRect();
    if (r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) return false;
    var clip = el.parentNode && el.parentNode.closest ? el.parentNode.closest('[data-nav-clip]') : null;
    if (clip) {
      var c = clip.getBoundingClientRect();
      var visible = Math.min(r.right, c.right) - Math.max(r.left, c.left);
      if (visible < r.width * 0.5) return false;
    }
    return true;
  }

  function defaultFocus(layer) {
    var d = layer.opts.defaultFocus;
    var el = typeof d === 'function' ? d(layer.el) : (typeof d === 'string' ? layer.el.querySelector(d) : null);
    if (el && isShown(el)) return el;
    return focusables(layer.el)[0] || null;
  }

  function focus(el, opts) {
    opts = opts || {};
    if (!el || el === current) return;
    var prev = current;
    if (prev) prev.classList.remove('focused');
    current = el;
    el.classList.add('focused');
    var group = el.closest('[data-nav-group]');
    if (group) group.navLast = el;
    if (!opts.silent) {
      el.dispatchEvent(new CustomEvent('navfocus', { bubbles: true, detail: { prev: prev, pointer: !!opts.pointer } }));
    }
  }

  // After a re-render, put focus back on the element with the same data-key.
  function restore() {
    var layer = top();
    if (!layer) return;
    if (current && layer.el.contains(current) && isShown(current)) {
      current.classList.add('focused');
      return;
    }
    var key = current && current.getAttribute('data-key');
    var el = null;
    if (key) {
      el = focusables(layer.el).filter(function (n) { return n.getAttribute('data-key') === key; })[0] || null;
    }
    if (current) current.classList.remove('focused');
    current = null;
    focus(el || defaultFocus(layer), { silent: true });
  }

  function groupEntry(group) {
    var last = group.navLast;
    if (last && !group.contains(last)) {
      // The group was re-rendered: find the same item again by its data-key.
      var key = last.getAttribute('data-key');
      last = key ? focusables(group).filter(function (n) { return n.getAttribute('data-key') === key; })[0] : null;
    }
    if (last && isShown(last)) return last;
    return focusables(group)[0] || null;
  }

  // Explicit data-nav-<dir> target. The element's own attribute applies
  // first; an ancestor's applies only when leaving that group.
  function override(el, dir, layer, ancestors) {
    var node = ancestors ? el.parentNode : el, spec = null;
    while (node && node !== layer.el && node.getAttribute) {
      if (node.hasAttribute('data-nav-' + dir)) { spec = node.getAttribute('data-nav-' + dir); break; }
      if (!ancestors) break;
      node = node.parentNode;
    }
    if (!spec) return null;
    if (spec === 'none') return false;
    var target = layer.el.querySelector(spec);
    if (!target) return null;
    if (target.classList.contains('focusable')) return isShown(target) ? target : null;
    return groupEntry(target);
  }

  // Pick the closest candidate in a direction, preferring aligned elements.
  function nearest(from, cands, dir) {
    var a = from.getBoundingClientRect();
    var ax = (a.left + a.right) / 2, ay = (a.top + a.bottom) / 2;
    var best = null, bestScore = Infinity;
    cands.forEach(function (el) {
      var b = el.getBoundingClientRect();
      var bx = (b.left + b.right) / 2, by = (b.top + b.bottom) / 2;
      var primary, gap, offset;
      if (dir === 'down' || dir === 'up') {
        if (dir === 'down' ? (by <= ay || b.top < a.top + a.height * 0.5) : (by >= ay || b.bottom > a.bottom - a.height * 0.5)) return;
        primary = Math.max(0, dir === 'down' ? b.top - a.bottom : a.top - b.bottom);
        gap = b.right < a.left ? a.left - b.right : (b.left > a.right ? b.left - a.right : 0);
        offset = Math.abs(bx - ax);
      } else {
        if (dir === 'right' ? (bx <= ax || b.left < a.left + a.width * 0.5) : (bx >= ax || b.right > a.right - a.width * 0.5)) return;
        primary = Math.max(0, dir === 'right' ? b.left - a.right : a.left - b.right);
        gap = b.bottom < a.top ? a.top - b.bottom : (b.top > a.bottom ? b.top - a.bottom : 0);
        offset = Math.abs(by - ay);
      }
      var score = primary + gap * 3 + offset * 0.25;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    return best;
  }

  function move(dir) {
    var layer = top();
    if (!layer) return false;
    if (!current || !layer.el.contains(current) || !isShown(current)) {
      focus(defaultFocus(layer));
      return true;
    }

    var target = override(current, dir, layer, false);
    if (target === false) return false;
    if (target) { focus(target); return true; }

    var group = current.closest('[data-nav-group]');
    var axis = group ? group.getAttribute('data-nav-axis') : null;
    var along = (axis === 'x' && (dir === 'left' || dir === 'right')) || (axis === 'y' && (dir === 'up' || dir === 'down'));
    if (along) {
      var items = focusables(group);
      var next = items[items.indexOf(current) + (dir === 'right' || dir === 'down' ? 1 : -1)];
      if (next) { focus(next); return true; }
    }

    target = override(current, dir, layer, true);
    if (target === false) return false;
    if (target) { focus(target); return true; }

    var cands = focusables(layer.el).filter(function (el) {
      return el !== current && !(along && group.contains(el)) && inView(el);
    });
    var best = nearest(current, cands, dir);
    if (!best) return false;
    var bestGroup = best.closest('[data-nav-group]');
    if (bestGroup && bestGroup !== group && bestGroup.hasAttribute('data-nav-remember')) {
      var remembered = groupEntry(bestGroup);
      if (remembered && inView(remembered)) best = remembered;
    }
    focus(best);
    return true;
  }

  function activate(el) {
    if (!el) return;
    var now = Date.now();
    // In pointer mode the OK button can fire both a click and an Enter key.
    if (lastClick.el === el && now - lastClick.t < 450) return;
    lastKeyActivate = { el: el, t: now };
    el.click();
  }

  function back() {
    var layer = top();
    if (!layer) return;
    if (layer.opts.onBack && layer.opts.onBack() === true) return;
    if (layers.length > 1) {
      if (layer.opts.close) layer.opts.close();
      else popLayer(layer.el);
      return;
    }
    if (hooks.onRootBack) hooks.onRootBack();
  }

  function setPointer(on) {
    if (pointer === on) return;
    pointer = on;
    document.body.classList.toggle('pointer', on);
  }

  function onKeyDown(e) {
    var code = e.keyCode || e.which;
    if (hooks.onActivity) hooks.onActivity();
    var layer = top();
    if (layer && layer.opts.onKey && layer.opts.onKey(e, code) === true) {
      e.preventDefault();
      return;
    }
    if (KEY_DIR[code]) {
      e.preventDefault();
      setPointer(false);
      move(KEY_DIR[code]);
      return;
    }
    if (code === 13) {
      e.preventDefault();
      if (!current || !layer || !layer.el.contains(current)) move('down');
      else activate(current);
      return;
    }
    if (BACK_KEYS[code]) {
      e.preventDefault();
      back();
      return;
    }
    if (hooks.onKey && hooks.onKey(e, code) === true) e.preventDefault();
  }

  function onClickCapture(e) {
    if (!e.isTrusted) return;
    var el = e.target && e.target.closest ? e.target.closest('.focusable') : null;
    var now = Date.now();
    if (el && lastKeyActivate.el === el && now - lastKeyActivate.t < 450) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (el) lastClick = { el: el, t: now };
  }

  function onMouseOver(e) {
    var layer = top();
    if (!layer || !pointer) return;
    var el = e.target && e.target.closest ? e.target.closest('.focusable') : null;
    if (el && layer.el.contains(el) && isShown(el)) focus(el, { pointer: true });
  }

  function onWheel(e) {
    var layer = top();
    var group = e.target && e.target.closest ? e.target.closest('[data-nav-group]') : null;
    if (!layer || !group || !layer.el.contains(group)) return;
    e.preventDefault();
    if (wheelLock) return;
    wheelLock = true;
    setTimeout(function () { wheelLock = false; }, 130);
    var forward = (e.deltaY || e.deltaX) > 0;
    if (!current || !group.contains(current)) { focus(groupEntry(group)); return; }
    var axis = group.getAttribute('data-nav-axis');
    move(axis === 'x' ? (forward ? 'right' : 'left') : (forward ? 'down' : 'up'));
  }

  function init(h) {
    hooks = h || {};
    document.addEventListener('keydown', onKeyDown, false);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('mouseover', onMouseOver, false);
    document.addEventListener('mousemove', function () {
      setPointer(true);
      if (hooks.onActivity) hooks.onActivity();
    }, false);
    document.addEventListener('wheel', onWheel, { passive: false });
    // webOS: the Magic Remote cursor appears/disappears
    document.addEventListener('cursorStateChange', function (e) {
      setPointer(!!(e.detail && e.detail.visibility));
    }, false);
  }

  function setRoot(el, opts) {
    layers = [{ el: el, opts: opts || {}, saved: null }];
  }

  function pushLayer(el, opts) {
    layers.push({ el: el, opts: opts || {}, saved: current });
    if (current) current.classList.remove('focused');
    current = null;
    focus(defaultFocus(top()), { silent: true });
  }

  function popLayer(el) {
    var idx = -1;
    layers.forEach(function (l, i) { if (l.el === el) idx = i; });
    if (idx <= 0) return;
    var wasTop = idx === layers.length - 1;
    var entry = layers.splice(idx, 1)[0];
    if (!wasTop) return;
    if (current) current.classList.remove('focused');
    current = entry.saved;
    restore();
  }

  WX.nav = {
    init: init,
    setRoot: setRoot,
    pushLayer: pushLayer,
    popLayer: popLayer,
    focus: focus,
    move: move,
    restore: restore,
    activate: activate,
    back: back,
    current: function () { return current; },
    depth: function () { return layers.length; },
    isPointer: function () { return pointer; }
  };
})(window.WX);
