// Circle profile photo with the Captain ring and the Badass Badge seal. Builds DOM safely (no innerHTML).
(function () {
  var NS = 'http://www.w3.org/2000/svg';
  function seal() {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'seal'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Badass Badge: verified');
    var pts = [];
    for (var i = 0; i < 24; i++) { var r = i % 2 ? 41 : 49, a = (Math.PI * 2 * i) / 24 - Math.PI / 2; pts.push((50 + r * Math.cos(a)).toFixed(1) + ',' + (50 + r * Math.sin(a)).toFixed(1)); }
    var burst = document.createElementNS(NS, 'polygon'); burst.setAttribute('points', pts.join(' ')); burst.setAttribute('fill', '#D9A441'); burst.setAttribute('stroke', '#08080A'); burst.setAttribute('stroke-width', '3');
    var check = document.createElementNS(NS, 'path'); check.setAttribute('d', 'M30 52 L45 66 L71 36'); check.setAttribute('fill', 'none'); check.setAttribute('stroke', '#08080A'); check.setAttribute('stroke-width', '9'); check.setAttribute('stroke-linecap', 'round'); check.setAttribute('stroke-linejoin', 'round');
    var t = document.createElementNS(NS, 'title'); t.textContent = 'Badass Badge: verified 1-mile proof under 13 minutes';
    svg.appendChild(t); svg.appendChild(burst); svg.appendChild(check);
    return svg;
  }
  function make(o) {
    var box = document.createElement('span');
    box.className = 'mav' + (o.captain ? ' captain' : '');
    box.style.setProperty('--s', (o.size || 64) + 'px');
    var ph = document.createElement('span'); ph.className = 'ph';
    function initials() { ph.textContent = (String(o.name || '?').trim()[0] || '?').toUpperCase(); }
    if (o.src) {
      var img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.src = o.src;
      img.onerror = function () { img.remove(); initials(); };
      ph.appendChild(img);
    } else initials();
    box.appendChild(ph);
    if (o.badass) box.appendChild(seal());
    return box;
  }
  function tags(o) {
    var wrap = document.createElement('span'); wrap.className = 'tags';
    if (o.captain) { var c = document.createElement('span'); c.className = 'tag captain'; c.textContent = 'Captain'; wrap.appendChild(c); }
    if (o.badass) { var b = document.createElement('span'); b.className = 'tag badass'; b.textContent = 'Badass'; wrap.appendChild(b); }
    return wrap;
  }
  window.MacAvatar = { make: make, tags: tags };
})();
