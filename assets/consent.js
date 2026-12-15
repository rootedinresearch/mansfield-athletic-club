/* Cookie consent: Google Analytics and the Meta pixel load only after the visitor accepts. Rejecting or ignoring keeps both off.

   First-party consent counting (aggregate only, see lib/consent-api.mjs and docs/CONSENT-MEASUREMENT.md):
   we send our own server three event names so the owner can see how many visitors accept, reject or never choose.
   Nothing is written to the visitor's device for this: no cookie, no localStorage, no ID. The request carries only
   {event, page path, mobile/desktop, utm_source}. Requests are sent without cookies (credentials: 'omit').
   - banner_shown is sent once per LANDING view (empty or external referrer), so clicking around the site does not
     count the same visitor on every page.
   - consent_accept / consent_reject are sent once, when the visitor clicks.
   Visitors who already chose never see the banner, and visitors with Global Privacy Control get no banner, so
   neither group is counted. The rates are therefore "among banner views", not "among all visitors". */
(function () {
  var KEY = 'mac-analytics-consent', ID = 'G-4NXZP3DL0R', PIXEL = '1146083675004600';
  var gaLoaded = false, metaLoaded = false;
  function loadAnalytics() {
    if (gaLoaded) return; gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { dataLayer.push(arguments); };
    gtag('js', new Date()); gtag('config', ID);
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
  }
  // Meta (Facebook) pixel: same choice as analytics. Loads only after Accept.
  function loadMetaPixel() {
    if (metaLoaded) return; metaLoaded = true;
    if (!window.fbq) {
      var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      window._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    }
    var s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    fbq('init', PIXEL); fbq('track', 'PageView');
  }
  // Global Privacy Control: a visitor's browser signal to opt out of sale or sharing. Honored as Decline, with no banner.
  if (navigator.globalPrivacyControl === true) return;
  var choice = null; try { choice = localStorage.getItem(KEY); } catch (e) {}
  if (choice === 'granted') { loadAnalytics(); loadMetaPixel(); return; }
  if (choice === 'denied') return;

  // First-party, aggregate-only count. Never throws, never blocks the page, never touches storage.
  function count(event) {
    try {
      if (navigator.webdriver || typeof fetch !== 'function') return;
      var src = '';
      try { src = new URLSearchParams(location.search).get('utm_source') || sessionStorage.getItem('mac_utm_source') || ''; } catch (e) {}
      var mobile = false; try { mobile = !!(window.matchMedia && window.matchMedia('(max-width: 767px)').matches); } catch (e) {}
      fetch('/api/account?action=consent-event', {
        method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ event: event, path: location.pathname, device: mobile ? 'mobile' : 'desktop', source: String(src).slice(0, 40) })
      }).catch(function () {});
    } catch (e) {}
  }
  function isLanding() {
    try {
      if (!document.referrer) return true;
      return new URL(document.referrer).host !== location.host;
    } catch (e) { return true; }
  }
  function ready(fn) { document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn(); }
  ready(function () {
    var css = document.createElement('style');
    // On phones the bar is compact and the sticky "Start Your Free Trial" button (index.html #stickyCta) is lifted above it, so the bar never covers that CTA.
    css.textContent = '.mac-consent{position:fixed;left:0;right:0;bottom:0;z-index:200;background:#111114;color:#F4F4F6;border-top:1px solid rgba(217,164,65,.5);padding:14px 16px;font:14px/1.5 Inter,Arial,sans-serif;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}' +
      '@media (max-width:767px){.mac-consent{padding:10px 12px;gap:8px;font-size:12px;line-height:1.4}.mac-consent button{padding:8px 12px!important}}' +
      '#stickyCta{bottom:var(--consent-h,0px)!important}';
    document.head.appendChild(css);
    var bar = document.createElement('div');
    bar.className = 'mac-consent';
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Cookie choice');
    bar.innerHTML = '<span style="max-width:640px">We use cookies to see which pages are useful and, if you accept, to show Mansfield Athletic Club ads on Facebook and Instagram. If you accept, Google Analytics and Meta (Facebook) may receive data from your visit for those purposes. Analytics and ad tools load only if you accept. We also keep an anonymous count of how many visitors accept or reject. <a href="/privacy" style="color:#D9A441">Privacy notice</a></span>' +
      '<span style="display:flex;gap:8px"><button type="button" data-c="denied" style="background:transparent;color:#F4F4F6;border:1px solid #F4F4F6;padding:10px 14px;cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Reject non-essential</button>' +
      '<button type="button" data-c="granted" style="background:#D9A441;color:#08080A;border:0;padding:10px 14px;cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Accept</button></span>';
    var chosen = false;
    function lift() { try { document.documentElement.style.setProperty('--consent-h', bar.offsetHeight + 'px'); } catch (e) {} }
    bar.addEventListener('click', function (e) {
      var c = e.target && e.target.getAttribute && e.target.getAttribute('data-c'); if (!c || chosen) return;
      chosen = true;
      try { localStorage.setItem(KEY, c); } catch (err) {}
      bar.remove();
      try { window.removeEventListener('resize', lift); document.documentElement.style.removeProperty('--consent-h'); } catch (err) {}
      count(c === 'granted' ? 'consent_accept' : 'consent_reject');
      if (c === 'granted') { loadAnalytics(); loadMetaPixel(); }
    });
    document.body.appendChild(bar);
    lift(); try { window.addEventListener('resize', lift); } catch (e) {}
    if (isLanding()) count('banner_shown');
  });
})();
