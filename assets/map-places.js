// Nearby public parks and trailheads for the Captain's pin picker.
// Data: OpenStreetMap via the public Overpass API (queried from the Captain's browser, only while the picker is in use).
// Classic script (no modules) so the portal can load it directly; tests load it in a vm sandbox.
(function (root) {
  var KINDS = { park: 'Park', nature_reserve: 'Nature reserve', recreation_ground: 'Recreation ground', trailhead: 'Trailhead' };
  var ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  var MAX_SPAN_DEG = 0.6; // skip huge views so a query stays small
  var cache = new Map();

  function buildQuery(b) {
    var bb = [b.south, b.west, b.north, b.east].map(function (n) { return Number(n).toFixed(5); }).join(',');
    return '[out:json][timeout:20];(' +
      'nwr["leisure"~"^(park|nature_reserve|recreation_ground)$"]["name"](' + bb + ');' +
      'nwr["highway"="trailhead"]["name"](' + bb + ');' +
      ');out center tags 200;';
  }

  function kindOf(tags) {
    if (tags.highway === 'trailhead') return 'trailhead';
    return tags.leisure !== 'trailhead' && Object.prototype.hasOwnProperty.call(KINDS, tags.leisure) ? tags.leisure : null;
  }

  function distKm(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Named, non-private places only; one result per name and kind (nearest wins); nearest first.
  function parsePlaces(json, center, limit) {
    var seen = new Map();
    var els = (json && json.elements) || [];
    for (var i = 0; i < els.length; i++) {
      var e = els[i], t = e.tags || {};
      var name = String(t.name || '').trim();
      if (!name) continue;
      if (t.access === 'private' || t.access === 'no') continue;
      var kind = kindOf(t);
      if (!kind) continue;
      var lat = typeof e.lat === 'number' ? e.lat : (e.center && e.center.lat);
      var lng = typeof e.lon === 'number' ? e.lon : (e.center && e.center.lon);
      if (typeof lat !== 'number' || typeof lng !== 'number') continue;
      var d = distKm(center, { lat: lat, lng: lng });
      var key = name.toLowerCase() + '|' + kind;
      var prev = seen.get(key);
      if (!prev || d < prev.distKm) seen.set(key, { id: e.type + '/' + e.id, name: name, kind: kind, label: KINDS[kind], lat: lat, lng: lng, distKm: d });
    }
    return Array.from(seen.values()).sort(function (a, b) { return a.distKm - b.distKm; }).slice(0, limit || 12);
  }

  // Returns a list, or null when the view is too large (caller asks the Captain to zoom in). Throws if every endpoint fails.
  async function fetchPlaces(bounds, center, opts) {
    opts = opts || {};
    if (bounds.north - bounds.south > MAX_SPAN_DEG || bounds.east - bounds.west > MAX_SPAN_DEG) return null;
    var key = [bounds.south, bounds.west, bounds.north, bounds.east].map(function (n) { return Number(n).toFixed(3); }).join(',');
    if (cache.has(key)) return parsePlaces(cache.get(key), center, opts.limit);
    var doFetch = opts.fetchImpl || root.fetch.bind(root);
    var body = 'data=' + encodeURIComponent(buildQuery(bounds));
    var lastErr;
    for (var i = 0; i < ENDPOINTS.length; i++) {
      var ctl = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      var timer = ctl ? root.setTimeout(function () { ctl.abort(); }, 12000) : null;
      try {
        var r = await doFetch(ENDPOINTS[i], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body, signal: ctl ? ctl.signal : undefined });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var json = await r.json();
        if (cache.size >= 30) cache.delete(cache.keys().next().value);
        cache.set(key, json);
        return parsePlaces(json, center, opts.limit);
      } catch (err) { lastErr = err; }
      finally { if (timer) root.clearTimeout(timer); }
    }
    throw lastErr || new Error('Places unavailable');
  }

  root.MacPlaces = { buildQuery: buildQuery, parsePlaces: parsePlaces, fetchPlaces: fetchPlaces, distKm: distKm, KINDS: KINDS };
})(typeof window !== 'undefined' ? window : globalThis);
