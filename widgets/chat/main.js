// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Teletype's theme and the typewriter: text that prints character by character.
var TT = (function () {
  var root = document.documentElement;
  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ph', f.accent || '#5CFF8F');
    set('--po', String((+f.plateOpacity || 90) / 100));
    set('--s', String((+f.textSize || 100) / 100));
    set('--scan', f.scanlines === false ? 'none' : 'block');
  }
  Kit.onFields(theme);
  function reduced() { return root.classList.contains('reduce-motion'); }
  function prompt() { var p = Kit.fields().prompt; return p == null || p === '' ? '~/stream $' : String(p); }
  function hm(ts) {
    var d = new Date(ts || Date.now()), h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  // Prints el's text (and its pictures, as they are reached) one character at a time at the
  // typing speed; long lines take at most maxSec (default 2.5 s). With reduced motion the line
  // appears whole with a short fade. done() runs when it's all there.
  function type(el, done, maxSec) {
    if (el._ty) { clearInterval(el._ty); el._ty = null; }
    var nodes = [], total = 0;
    (function walk(n) {
      Array.prototype.forEach.call(n.childNodes, function (c) {
        if (c.nodeType === 3) { if (c.data) { nodes.push({ t: c, s: c.data }); total += c.data.length; } }
        else if (c.nodeType === 1 && !c.hasAttribute('data-nt')) {
          if (!c.childNodes.length || c.tagName === 'IMG' || c.tagName === 'svg') { nodes.push({ e: c }); total += 1; }
          else walk(c);
        }
      });
    })(el);
    var cps = Math.max(1, +Kit.fields().typingSpeed || 40);
    if (reduced() || !total) {
      if (reduced() && total) { el.classList.remove('fadein'); void el.offsetWidth; el.classList.add('fadein'); }
      if (done) done();
      return;
    }
    cps = Math.max(cps, total / (maxSec || 2.5));
    nodes.forEach(function (n) { if (n.t) n.t.data = ''; else n.e.style.visibility = 'hidden'; });
    var start = performance.now(), shown = -1;
    el._ty = setInterval(function () {
      var k = Math.min(total, Math.floor((performance.now() - start) / 1000 * cps));
      if (k === shown) return;
      shown = k;
      var left = k;
      nodes.forEach(function (n) {
        if (n.t) { var take = Math.max(0, Math.min(n.s.length, left)); n.t.data = n.s.slice(0, take); left -= take; }
        else { n.e.style.visibility = left > 0 ? '' : 'hidden'; if (left > 0) left -= 1; }
      });
      if (k >= total) { clearInterval(el._ty); el._ty = null; if (done) done(); }
    }, 25);
  }
  function bar(done, total) {
    var t = Math.max(1, total | 0), d = Math.max(0, Math.min(t, Math.round(done)));
    return '[<span class="bt"><span class="bf' + (d ? '' : ' z') + '" style="width:' + d + 'ch"></span><span class="be" style="width:' + (t - d) + 'ch"></span></span>]';
  }
  return { type: type, bar: bar, prompt: prompt, hm: hm, reduced: reduced };
})();

// Teletype chat log: terminal lines, newest at the bottom, blinking block cursor on the latest.
var log = document.getElementById('log'), titleEl = document.getElementById('title'), countEl = document.getElementById('count');
var items = [], seen = {};
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function nameHtml(e, f) {
  var b = Kit.badge(e), tag = f.showBadges !== false && b ? '[' + b + '] ' : '';
  var label = Kit.esc(tag + Kit.name(e) + ':');
  if (f.ownColours && e.user.color) return '<span style="color:' + Kit.esc(e.user.color) + '">' + label + '</span>';
  if (b === 'vip') return '<span class="am">' + label + '</span>';
  if (b) return '<span class="ph">' + label + '</span>';
  return '<span>' + label + '</span>';
}
function buildRow(e, f) {
  var d = document.createElement('div');
  d.className = 'ln';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var parts = [];
  if (f.showTime !== false) parts.push('<span class="dim">' + Kit.esc(TT.hm(e.ts_ms)) + '</span> ');
  if (f.showPlatform !== false && e.platform) parts.push('<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">');
  parts.push(nameHtml(e, f) + ' ' + Kit.message(e, '1.2em'));
  d.innerHTML = parts.join('');
  return d;
}
function syncChrome() {
  var f = Kit.fields();
  titleEl.textContent = f.title || 'chat.log';
  var old = log.querySelector('.cur');
  if (old) old.remove();
  var emp = log.querySelector('.empty');
  var rows = log.querySelectorAll('.ln:not(.empty):not(.gone)');
  var n = rows.length;
  countEl.textContent = n + (n === 1 ? ' line' : ' lines');
  if (!n) {
    if (!emp) {
      emp = document.createElement('div');
      emp.className = 'ln empty dim';
      log.appendChild(emp);
    }
    emp.innerHTML = Kit.esc(f.emptyText || 'waiting for chat...') + '<span class="cur" data-nt></span>';
  } else {
    if (emp) emp.remove();
    var cur = document.createElement('span');
    cur.className = 'cur';
    cur.setAttribute('data-nt', '');
    rows[rows.length - 1].appendChild(cur);
  }
}
function trim() {
  var max = Math.max(1, +Kit.fields().maxMessages || 10);
  var rows = log.querySelectorAll('.ln:not(.empty)');
  for (var i = 0; i < rows.length - max; i++) rows[i].remove();
}
function addRow(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = buildRow(e, f);
  log.appendChild(d);
  trim();
  syncChrome();
  if (animate) TT.type(d, null, 0.9);
  var life = +f.lifetime || 0;
  if (life > 0) {
    setTimeout(function () {
      if (!d.parentNode) return;
      d.classList.add('gone');
      setTimeout(function () { if (d.parentNode) { d.remove(); syncChrome(); } }, 360);
    }, life * 1000);
  }
}
function renderAll() {
  var f = Kit.fields(), max = Math.max(1, +f.maxMessages || 10);
  log.innerHTML = '';
  if (!(+f.lifetime > 0)) {
    var vis = items.filter(function (e) { return shown(e, f); }).slice(-max);
    vis.forEach(function (e) { log.appendChild(buildRow(e, f)); });
  }
  syncChrome();
}
function removeDel(e) {
  var k = e.kind || {};
  items = items.filter(function (x) {
    return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
  });
  Array.prototype.slice.call(log.querySelectorAll('.ln:not(.empty)')).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
  syncChrome();
}
lightair.on('load', function (api) {
  items = []; seen = {};
  (api.recents || []).forEach(function (e) {
    if (!e || seen[e.id]) return;
    seen[e.id] = true;
    if (Kit.kind(e) === 'deletion') removeDel(e);
    else if (Kit.kind(e) === 'message') items.push(e);
  });
  renderAll();
});
lightair.on('event', function (e) {
  if (!e || seen[e.id]) return;
  seen[e.id] = true;
  if (Kit.kind(e) === 'deletion') { removeDel(e); return; }
  if (Kit.kind(e) === 'message') {
    items.push(e);
    if (items.length > 100) items.shift();
    addRow(e, true);
  }
});
Kit.onFields(function () { if (lightair.loaded) renderAll(); });
