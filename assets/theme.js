// Light/dark theme with a header toggle, plus a skip-to-content link. The choice is remembered on this device only.
(function () {
  var KEY = 'mac-theme', root = document.documentElement;
  function stored() { try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch (e) { return null; } }
  function remember(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode: choice lasts this visit only */ } }
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  var system = function () { if (window.MAC_DEFAULT_THEME) return window.MAC_DEFAULT_THEME; return mq && mq.matches ? 'light' : 'dark'; };
  root.setAttribute('data-theme', stored() || system());
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (!stored()) { root.setAttribute('data-theme', system()); sync(); } });

  var btn = null;
  function sync() {
    if (!btn) return;
    var light = root.getAttribute('data-theme') === 'light';
    btn.textContent = light ? 'Dark mode' : 'Light mode';
    btn.setAttribute('aria-label', 'Switch to ' + (light ? 'dark' : 'light') + ' mode');
  }
  document.addEventListener('DOMContentLoaded', function () {
    var main = document.querySelector('main');
    if (main) {
      if (!main.id) main.id = 'main';
      main.setAttribute('tabindex', '-1');
      var skip = document.createElement('a');
      skip.className = 'skip'; skip.href = '#' + main.id; skip.textContent = 'Skip to main content';
      document.body.insertBefore(skip, document.body.firstChild);
    }
    var hdr = document.querySelector('header');
    if (hdr) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'themebtn';
      btn.onclick = function () {
        var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        root.setAttribute('data-theme', next); remember(next); sync();
      };
      var right = document.createElement('div'); right.className = 'hright';
      Array.prototype.slice.call(hdr.children).filter(function (n) { return !n.classList.contains('brand'); }).forEach(function (n) { right.appendChild(n); });
      right.appendChild(btn); hdr.appendChild(right); sync();
    }
  });
})();
