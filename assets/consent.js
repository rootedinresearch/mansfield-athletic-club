/* Cookie consent: Google Analytics loads only after the visitor accepts. Declining keeps analytics off. */
(function () {
  var KEY = 'mac-analytics-consent', ID = 'G-4NXZP3DL0R';
  function loadAnalytics() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { dataLayer.push(arguments); };
    gtag('js', new Date()); gtag('config', ID);
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
  }
  // Global Privacy Control: a visitor's browser signal to opt out of sale or sharing. Honored as Decline, with no banner.
  if (navigator.globalPrivacyControl === true) return;
  var choice = null; try { choice = localStorage.getItem(KEY); } catch (e) {}
  if (choice === 'granted') { loadAnalytics(); loadMetaPixel(); return; }
  if (choice === 'denied') return;
  // Meta (Facebook) pixel: same choice as analytics. Loads only after Accept.
  function loadMetaPixel() {
    if (!window.fbq) {
      var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      window._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    }
    var s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    fbq('init', '1146083675004600'); fbq('track', 'PageView');
  }
  function ready(fn) { document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn(); }
  ready(function () {
    var bar = document.createElement('div');
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Cookie choice');
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:200;background:#111114;color:#F4F4F6;border-top:1px solid rgba(217,164,65,.5);padding:14px 16px;font:14px/1.5 Inter,Arial,sans-serif;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between';
    bar.innerHTML = '<span style="max-width:640px">We use cookies to see which pages are useful and, if you accept, to show Mansfield Athletic Club ads on Facebook and Instagram. If you accept, Google Analytics and Meta (Facebook) may receive data from your visit for those purposes. Nothing loads until you choose. <a href="/privacy" style="color:#D9A441">Privacy notice</a></span>' +
      '<span style="display:flex;gap:8px"><button type="button" data-c="denied" style="background:transparent;color:#F4F4F6;border:1px solid #F4F4F6;padding:10px 14px;cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Reject non-essential</button>' +
      '<button type="button" data-c="granted" style="background:#D9A441;color:#08080A;border:0;padding:10px 14px;cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Accept</button></span>';
    bar.addEventListener('click', function (e) {
      var c = e.target && e.target.getAttribute && e.target.getAttribute('data-c'); if (!c) return;
      try { localStorage.setItem(KEY, c); } catch (err) {}
      bar.remove(); if (c === 'granted') { loadAnalytics(); loadMetaPixel(); }
    });
    document.body.appendChild(bar);
  });
})();
