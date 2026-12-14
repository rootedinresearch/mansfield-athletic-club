/* MAC installable app: service worker registration + "Install App" button (Android/desktop Chromium + iOS help sheet). */
(function () {
  'use strict';
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {}); });
  }

  var KEY = 'mac_install_dismissed_at', SNOOZE = 14 * 24 * 60 * 60 * 1000;
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  if (standalone) return;
  var ua = navigator.userAgent || '';
  var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var deferred = null, banner = null;

  function snoozed() { try { var t = +localStorage.getItem(KEY); return t && Date.now() - t < SNOOZE; } catch (e) { return false; } }
  function snooze() { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {} }

  var css = document.createElement('style');
  css.textContent =
    '#macInstall{position:fixed;left:12px;right:12px;bottom:12px;z-index:900;display:flex;align-items:center;gap:12px;padding:12px 14px;background:var(--card,#111114);border:1px solid var(--gold,#D9A441);color:var(--bone,#F4F4F6);box-shadow:0 6px 24px rgba(0,0,0,.45);max-width:520px;margin:0 auto}' +
    '#macInstall[hidden],#macSheet[hidden]{display:none}' +
    '#macInstall img{width:40px;height:40px;flex:none}#macInstall .t{flex:1;font-size:13px;line-height:1.35}#macInstall .t b{display:block;font-family:Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.12em;font-size:14px}' +
    '#macInstall button.go{padding:10px 14px;font-size:13px}#macInstall button.x{background:none;border:0;color:var(--ash,#BDBDC6);font-size:22px;line-height:1;padding:4px 8px;letter-spacing:0}' +
    '#macSheet{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center}' +
    '#macSheet .s{width:100%;max-width:520px;background:var(--card,#111114);color:var(--bone,#F4F4F6);border-top:2px solid var(--gold,#D9A441);padding:22px 22px calc(26px + env(safe-area-inset-bottom));animation:macUp .22s ease-out}' +
    '@keyframes macUp{from{transform:translateY(100%)}to{transform:none}}' +
    '#macSheet h2{margin:0 0 14px;font-family:Oswald,"Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.1em;font-size:20px}' +
    '#macSheet ol{margin:0 0 14px;padding-left:22px;font-size:15px;line-height:1.9}#macSheet svg{vertical-align:-5px;width:22px;height:22px;color:var(--blue,#4DA3FF)}' +
    '#macSheet p{margin:0 0 16px;font-size:12px;color:var(--ash,#BDBDC6);line-height:1.5}' +
    '@media (prefers-reduced-motion:reduce){#macSheet .s{animation:none}}';
  document.head.appendChild(css);

  var SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Share button"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';

  function build() {
    if (banner) return;
    banner = document.createElement('div');
    banner.id = 'macInstall'; banner.hidden = true; banner.setAttribute('role', 'region'); banner.setAttribute('aria-label', 'Install the MAC app');
    banner.innerHTML = '<img src="/assets/icons/icon-192.png" alt="" width="40" height="40"><div class="t"><b>Get the MAC app</b>Games and RSVPs one tap from your home screen.</div><button type="button" class="go" id="macInstallBtn">Install App</button><button type="button" class="x" id="macInstallX" aria-label="Dismiss">&times;</button>';
    document.body.appendChild(banner);
    document.getElementById('macInstallBtn').addEventListener('click', onInstall);
    document.getElementById('macInstallX').addEventListener('click', function () { snooze(); hide(); });
  }
  function show() { if (snoozed()) return; build(); banner.hidden = false; }
  function hide() { if (banner) banner.hidden = true; }

  function onInstall() {
    if (deferred) {
      var p = deferred; deferred = null; hide();
      p.prompt();
      p.userChoice.then(function (c) { if (c && c.outcome === 'dismissed') snooze(); }).catch(function () {});
    } else if (ios) { openSheet(); }
  }

  function openSheet() {
    var s = document.createElement('div');
    s.id = 'macSheet';
    s.innerHTML = '<div class="s" role="dialog" aria-modal="true" aria-labelledby="macSheetT"><h2 id="macSheetT">Install on iPhone / iPad</h2><ol><li>Tap <b>Share</b> ' + SHARE + '</li><li>Scroll and tap <b>Add to Home Screen</b></li><li>Tap <b>Add</b></li></ol><p>On iPhone and iPad this must be opened in Safari (or Chrome / Edge on iOS 16.4 and later).</p><button type="button" class="full" id="macSheetOk" style="width:100%">Got it</button></div>';
    function close() { s.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') close(); }
    s.addEventListener('click', function (e) { if (e.target === s) close(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(s);
    document.getElementById('macSheetOk').addEventListener('click', function () { close(); snooze(); hide(); });
    document.getElementById('macSheetOk').focus();
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e;
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  });
  window.addEventListener('appinstalled', function () { deferred = null; hide(); });

  if (ios) {
    var go = function () { show(); };
    if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
  }
})();
