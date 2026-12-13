/* PASIYA Christmas: falling snow + festive stripe on every page. The admin switches it on/off (menu > ADMIN > Christmas snow). */
(function () {
  'use strict';
  if (window.__psXmas) return; window.__psXmas = true;
  var D = document, KEY = 'pasiya_xmas', on = true, reduce = false, canvas, ctx, raf = 0, flakes = [], W = 0, H = 0, DPR = 1;
  try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  try { var s = localStorage.getItem(KEY); if (s === '0') on = false; } catch (e) {}

  /* ---------- styles ---------- */
  var st = D.createElement('style');
  st.textContent =
    '#psSnow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}' +
    '#psXmasBar{position:fixed;left:0;right:0;top:0;height:4px;z-index:41;pointer-events:none;background:repeating-linear-gradient(135deg,#e11d48 0 14px,#fff 14px 28px,#16a34a 28px 42px,#fff 42px 56px);opacity:.95;box-shadow:0 0 14px rgba(225,29,72,.45)}' +
    '#psXmasBar[hidden],#psSnow[hidden]{display:none}' +
    '.ps-xm{margin:6px 0 4px}' +
    '.ps-xm-row{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:46px;padding:0 12px;border-radius:13px;border:1px solid rgba(125,211,252,.4);background:linear-gradient(160deg,rgba(14,116,144,.28),rgba(30,41,59,.4));color:inherit;font:inherit;font-weight:600;cursor:pointer}' +
    '.ps-xm-row span{display:flex;align-items:center;gap:9px}' +
    '.ps-xm-sw{width:42px;height:24px;border-radius:99px;background:rgba(255,255,255,.18);position:relative;flex:none;transition:background .2s}' +
    '.ps-xm-sw:after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .2s}' +
    '.ps-xm-row[aria-checked="true"] .ps-xm-sw{background:#22c55e}.ps-xm-row[aria-checked="true"] .ps-xm-sw:after{transform:translateX(18px)}' +
    '.ps-xm-row[disabled]{opacity:.6}' +
    '.ps-xm-fab{position:fixed;left:14px;bottom:96px;z-index:60;width:48px;min-height:48px;height:48px;padding:0;justify-content:center;border-radius:50%;font-size:22px;box-shadow:0 10px 28px rgba(0,0,0,.4)}' +
    '.ps-xm-fab[aria-checked="false"]{filter:grayscale(1);opacity:.7}' +
    '#psXmasToast{position:fixed;left:50%;bottom:104px;transform:translate(-50%,20px);z-index:9999;padding:10px 18px;border-radius:99px;background:rgba(15,23,42,.92);color:#fff;border:1px solid rgba(255,255,255,.18);font-size:14px;opacity:0;transition:.3s;pointer-events:none;max-width:88vw;text-align:center}' +
    '#psXmasToast.show{opacity:1;transform:translate(-50%,0)}';
  D.head.appendChild(st);

  var bar = D.createElement('div'); bar.id = 'psXmasBar'; bar.setAttribute('aria-hidden', 'true');
  var toastEl = D.createElement('div'); toastEl.id = 'psXmasToast'; toastEl.setAttribute('role', 'status');
  function toast(t) { toastEl.textContent = t; toastEl.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { toastEl.classList.remove('show'); }, 3200); }

  /* ---------- snow ---------- */
  function size() {
    var phone = false; try { phone = matchMedia('(hover: none)').matches || innerWidth < 820; } catch (e) {}
    DPR = phone ? 1 : Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var n = phone ? 28 : Math.round(Math.min(130, Math.max(45, W * H / 13000)));
    while (flakes.length < n) flakes.push(make(true));
    flakes.length = n;
  }
  function make(anywhere) {
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, r: Math.random() * 2.6 + .8, v: Math.random() * .9 + .5, p: Math.random() * 6.28, s: Math.random() * .012 + .004, d: Math.random() * 1.2 - .6 };
  }
  function calm() { return false; }   // snow has its own switch (Page look > Falling snow)
  function frame() {
    if (calm()) { raf = 0; return; }
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i]; f.p += f.s * 3; f.y += f.v * (.6 + f.r / 3); f.x += Math.sin(f.p) * .5 + f.d * .25;
      if (f.y > H + 8) { flakes[i] = make(false); flakes[i].x = Math.random() * W; continue; }
      if (f.x > W + 8) f.x = -8; else if (f.x < -8) f.x = W + 8;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283);
      ctx.fillStyle = 'rgba(255,255,255,' + (.45 + f.r / 6).toFixed(2) + ')'; ctx.fill();
    }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (!canvas) {
      canvas = D.createElement('canvas'); canvas.id = 'psSnow'; canvas.setAttribute('aria-hidden', 'true');
      ctx = canvas.getContext('2d'); D.body.appendChild(canvas); addEventListener('resize', size);
    }
    canvas.hidden = false; size(); cancelAnimationFrame(raf); raf = 0; if (!reduce && !calm()) raf = requestAnimationFrame(frame);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; if (canvas) { canvas.hidden = true; ctx.clearRect(0, 0, W, H); } }
  D.addEventListener('visibilitychange', function () { if (!on || reduce) return; if (D.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf && !calm()) raf = requestAnimationFrame(frame); });
  D.addEventListener('ps:anim', function () { if (on && !reduce && !D.hidden && !raf && !calm()) raf = requestAnimationFrame(frame); });

  function apply(v, remember) {
    on = !!v; bar.hidden = !on;
    if (on) start(); else stop();
    if (remember) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {} }
    syncRows();
  }

  /* ---------- admin switch (inside the left menu, ADMIN section) ---------- */
  function syncRows() { Array.prototype.forEach.call(D.querySelectorAll('.ps-xm-row'), function (b) { b.setAttribute('aria-checked', on ? 'true' : 'false'); }); }
  function isAdmin() { var P = window.PS; return !!(P && P.me && P.me.role === 'admin'); }
  function rowHtml() { return '<button type="button" class="ps-xm-row" role="switch" aria-checked="' + on + '"><span>\u2744\uFE0F Christmas snow</span><i class="ps-xm-sw"></i></button>'; }
  function inject() {
    var fab = D.getElementById('psXmFab');
    if (!isAdmin()) {   // not signed in / not the admin: nothing is shown
      Array.prototype.forEach.call(D.querySelectorAll('.ps-xm'), function (n) { n.remove(); });
      if (fab) fab.remove();
      return;
    }
    // 1) left menu (every site, including the API site): ADMIN section
    Array.prototype.forEach.call(D.querySelectorAll('[data-ps-admin]'), function (el) {
      if (el.querySelector('.ps-xm')) return;
      var w = D.createElement('div'); w.className = 'ps-xm';
      w.innerHTML = (el.innerHTML.trim() ? '' : '<div class="ps-sec">ADMIN</div>') + rowHtml();
      el.appendChild(w);
    });
    // (the round bottom-left snow button was removed: the switch lives in the left menu > ADMIN only)
    if (fab) fab.remove();
  }
  D.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.ps-xm-row'); if (!b || b.disabled) return;
    var want = !on, P = window.PS; b.disabled = true;
    var tokenP = P && P.auth && P.auth.currentUser ? P.auth.currentUser.getIdToken() : Promise.reject(new Error('Sign in first.'));
    tokenP.then(function (t) {
      return fetch('/api/snow', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ on: want }) });
    }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Could not save.'); return d; }); })
      .then(function (d) { apply(d.on, true); toast(d.on ? '❄️ Christmas snow is ON for everyone' : 'Christmas snow is OFF for everyone'); })
      .catch(function (err) { toast('⚠️ ' + (err && err.message || 'Failed')); })
      .then(function () { b.disabled = false; });
  });

  /* ---------- boot ---------- */
  function boot() {
    D.body.appendChild(bar); D.body.appendChild(toastEl);
    apply(on, false);
    fetch('/api/snow', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) { if (d && typeof d.on === 'boolean') apply(d.on, true); }).catch(function () {});
    inject(); setInterval(inject, 1200);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
