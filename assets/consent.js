/* Cookie notice (opt-out model): Google Analytics and the Meta pixel load as soon as the page loads, so visits are counted
   before the notice is read. Visitors can opt out from the notice, and a browser Global Privacy Control signal is honored
   as an opt-out with no notice. The choice is saved on this device and also exposed as window.macTrackingOptOut so the
   signup form can pass it to the server, which then skips server-side ad conversions for that person.

   First-party notice counting (aggregate only, see lib/consent-api.mjs and docs/CONSENT-MEASUREMENT.md): because an opt-out
   never reaches GA4 or Meta, we count the notice on our own server. Events keep the names banner_shown, consent_accept
   ("Got it") and consent_reject ("Opt out"). Nothing is written to the device and no cookie is sent. The request carries only
   {event, page path, mobile/desktop, utm_source}. banner_shown is sent once per LANDING view (empty or external referrer);
   the click events are sent once. Visitors who already chose, and Global Privacy Control visitors, never see the notice and are
   not counted, so the rates are "among notice views", not "among all visitors". */
(function () {
  var KEY = 'mac-analytics-consent', ID = 'G-4NXZP3DL0R';
  function loadAnalytics() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { dataLayer.push(arguments); };
    gtag('js', new Date()); gtag('config', ID);
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
  }
  // Meta (Facebook) pixel.
  function loadMetaPixel() {
    if (!window.fbq) {
      var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      window._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    }
    var s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    fbq('init', '1146083675004600'); fbq('track', 'PageView');
  }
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
    try { return !document.referrer || new URL(document.referrer).host !== location.host; } catch (e) { return true; }
  }
  function ready(fn) { document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn(); }
  function stopTracking() {
    window.macTrackingOptOut = true;
    window['ga-disable-' + ID] = true;
    try { if (typeof window.fbq === 'function') window.fbq('consent', 'revoke'); } catch (e) {}
  }

  var choice = null; try { choice = localStorage.getItem(KEY); } catch (e) {}
  // Global Privacy Control and an earlier "Opt out" both keep analytics and the pixel off, with no notice.
  if (navigator.globalPrivacyControl === true || choice === 'denied') { stopTracking(); return; }
  window.macTrackingOptOut = false;
  loadAnalytics(); loadMetaPixel();
  if (choice === 'seen' || choice === 'granted') return; // already acknowledged (an older Accept counts)

  ready(function () {
    var bar = document.createElement('div');
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Cookie notice');
    var phone = false; try { phone = !!(window.matchMedia && window.matchMedia('(max-width: 767px)').matches); } catch (e) {}
    // Phones: a compact bar, so it never covers the sticky "Start Your Free Trial" button (which is lifted above it, see lift()).
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:200;background:#111114;color:#F4F4F6;border-top:1px solid rgba(217,164,65,.5);font:' + (phone ? '12px/1.4' : '14px/1.5') + ' Inter,Arial,sans-serif;display:flex;flex-wrap:wrap;gap:' + (phone ? '8px' : '12px') + ';align-items:center;justify-content:space-between;padding:' + (phone ? '10px 12px' : '14px 16px');
    bar.innerHTML = '<span style="max-width:640px">We use cookies to see which pages are useful and to show Mansfield Athletic Club ads on Facebook and Instagram. Google Analytics and Meta (Facebook) receive data from your visit for those purposes. You can opt out at any time. <a href="/privacy" style="color:#D9A441">Privacy notice</a></span>' +
      '<span style="display:flex;gap:8px"><button type="button" data-c="denied" style="background:transparent;color:#F4F4F6;border:1px solid #F4F4F6;padding:' + (phone ? '8px 12px' : '10px 14px') + ';cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Opt out</button>' +
      '<button type="button" data-c="seen" style="background:#D9A441;color:#08080A;border:0;padding:' + (phone ? '8px 12px' : '10px 14px') + ';cursor:pointer;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase">Got it</button></span>';
    var chosen = false;
    function lift() { try { var h = bar.offsetHeight; if (typeof h === 'number') document.documentElement.style.setProperty('--consent-h', h + 'px'); } catch (e) {} }
    bar.addEventListener('click', function (e) {
      var c = e.target && e.target.getAttribute && e.target.getAttribute('data-c'); if (!c || chosen) return;
      chosen = true;
      try { localStorage.setItem(KEY, c); } catch (err) {}
      bar.remove();
      try { window.removeEventListener('resize', lift); document.documentElement.style.removeProperty('--consent-h'); } catch (err) {}
      count(c === 'denied' ? 'consent_reject' : 'consent_accept');
      if (c === 'denied') stopTracking();
    });
    document.body.appendChild(bar);
    lift(); try { window.addEventListener('resize', lift); } catch (e) {}
    if (isLanding()) count('banner_shown');
  });
})();
