// Campus Pickup Series signup. Any <form data-campus-form data-campus="slug"> posts to /api/account?action=campus-join.
(function () {
  var params = new URLSearchParams(location.search);
  var source = (params.get('utm_source') || 'direct').slice(0, 60);
  document.querySelectorAll('form[data-campus-form]').forEach(function (form) {
    var msg = form.querySelector('.msg'), btn = form.querySelector('button[type=submit]');
    function say(text, ok) { msg.textContent = text; msg.className = 'msg ' + (ok ? 'ok' : 'err'); }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements, body = {
        campus: form.getAttribute('data-campus'), name: f.name.value, email: f.email.value,
        role: f.role ? f.role.value : '', campusName: f.campusName ? f.campusName.value : '', note: f.note ? f.note.value : '',
        sports: Array.prototype.slice.call(form.querySelectorAll('input[name=sports]:checked')).map(function (x) { return x.value; }),
        over18: !!(f.over18 && f.over18.checked), website: f.website ? f.website.value : '', source: source
      };
      btn.disabled = true; say('Saving...', true);
      fetch('/api/account?action=campus-join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (x) {
          btn.disabled = false;
          if (!x.ok) return say(x.j.message || 'Something went wrong. Try again in a minute.', false);
          form.reset();
          say(form.getAttribute('data-done') || 'You are on the roster. We will email you when games are scheduled.', true);
          if (window.gtag) { try { gtag('event', 'generate_lead', { campus: body.campus }); } catch (err) { /* analytics is optional */ } }
        })
        .catch(function () { btn.disabled = false; say('Could not reach the server. Check your connection and try again.', false); });
    });
  });
})();

// 3-step paid signup: 1 name + email, 2 connection + sports, 3 plan + agreements -> Stripe Checkout (14-day trial).
(function () {
  var root = document.querySelector('[data-campus-wizard]');
  if (!root) return;
  var campus = root.getAttribute('data-campus'), params = new URLSearchParams(location.search);
  var source = (params.get('utm_source') || 'direct').slice(0, 60);
  var steps = root.querySelectorAll('[data-step]'), dots = root.querySelectorAll('[data-dot]'), msgs = root.querySelectorAll('.msg');
  var ref = ''; try { ref = sessionStorage.getItem('campus_ref_' + campus) || ''; } catch (e) { /* storage may be blocked */ }
  var cur = 1;
  function show(n) {
    cur = n;
    steps.forEach(function (s) { s.hidden = Number(s.getAttribute('data-step')) !== n; });
    dots.forEach(function (d) { var k = Number(d.getAttribute('data-dot')); d.className = k === n ? 'on' : k < n ? 'done' : ''; });
    root.querySelectorAll('.msg').forEach(function (m) { m.textContent = ''; m.className = 'msg'; });
    var h = root.querySelector('[data-step="' + n + '"] h3'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  function say(n, text, ok) { var m = root.querySelector('[data-step="' + n + '"] .msg'); m.textContent = text; m.className = 'msg ' + (ok ? 'ok' : 'err'); }
  function post(action, body) {
    return fetch('/api/account?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); });
  }
  function busy(btn, on) { btn.disabled = on; }
  var f = root.elements;

  root.querySelector('[data-go="2"]').addEventListener('click', function () {
    var btn = this; if (f.website.value) return;
    if (!f.name.value.trim()) return say(1, 'Add your first name.', false);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.value.trim())) return say(1, 'Enter a valid email.', false);
    busy(btn, true); say(1, 'Saving...', true);
    post('campus-start', { campus: campus, name: f.name.value, email: f.email.value, website: f.website.value, source: source }).then(function (x) {
      busy(btn, false);
      if (!x.ok) return say(1, x.j.message || 'Something went wrong. Try again.', false);
      ref = x.j.ref; try { sessionStorage.setItem('campus_ref_' + campus, ref); } catch (e) { /* ignore */ }
      show(2);
    }).catch(function () { busy(btn, false); say(1, 'Could not reach the server. Check your connection.', false); });
  });
  root.querySelector('[data-go="3"]').addEventListener('click', function () {
    var btn = this;
    if (!f.role.value) return say(2, 'Pick how you are connected to the campus.', false);
    busy(btn, true); say(2, 'Saving...', true);
    post('campus-prefs', { ref: ref, role: f.role.value, note: f.note.value, sports: Array.prototype.slice.call(root.querySelectorAll('input[name=sports]:checked')).map(function (x) { return x.value; }) }).then(function (x) {
      busy(btn, false);
      if (!x.ok) { if (/start over/i.test(x.j.message || '')) show(1); return say(/start over/i.test(x.j.message || '') ? 1 : 2, x.j.message || 'Something went wrong.', false); }
      show(3);
    }).catch(function () { busy(btn, false); say(2, 'Could not reach the server. Check your connection.', false); });
  });
  root.querySelectorAll('[data-back]').forEach(function (b) { b.addEventListener('click', function () { show(Number(b.getAttribute('data-back'))); }); });

  var end = new Date(Date.now() + 14 * 86400000).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  root.querySelectorAll('[data-trial-end]').forEach(function (n) { n.textContent = end; });
  function plan() { var p = root.querySelector('input[name=plan]:checked'); return p ? p.value : 'annual'; }
  function sync() { root.querySelectorAll('[data-plan-text]').forEach(function (n) { n.textContent = plan() === 'annual' ? '$19.99 per year' : '$4.99 per month'; }); }
  root.querySelectorAll('input[name=plan]').forEach(function (r) { r.addEventListener('change', sync) }); sync();

  root.querySelector('[data-go="pay"]').addEventListener('click', function () {
    var btn = this;
    if (!f.over18.checked || !f.access.checked || !f.terms.checked) return say(3, 'Check all three boxes to continue.', false);
    busy(btn, true); say(3, 'Opening secure checkout...', true);
    post('campus-checkout', { ref: ref, plan: plan(), over18: f.over18.checked, access: f.access.checked, terms: f.terms.checked }).then(function (x) {
      if (x.ok && x.j.url) { location.href = x.j.url; return; }
      busy(btn, false);
      if (/start over/i.test(x.j.message || '')) { show(1); return say(1, x.j.message, false); }
      say(3, x.j.message || 'Something went wrong. Try again.', false);
    }).catch(function () { busy(btn, false); say(3, 'Could not reach the server. Check your connection.', false); });
  });

  var out = params.get('checkout');
  if (out === 'success') {
    try { sessionStorage.removeItem('campus_ref_' + campus); } catch (e) { /* ignore */ }
    steps.forEach(function (s) { s.hidden = true; }); root.querySelector('[data-done]').hidden = false;
    root.querySelector('.dots').hidden = true;
    if (window.gtag) { try { gtag('event', 'start_trial', { campus: campus }); } catch (e) { /* optional */ } }
    var sec = document.getElementById('join'); if (sec) sec.scrollIntoView();
  } else if (out === 'cancel' && ref) { show(3); var sec2 = document.getElementById('join'); if (sec2) sec2.scrollIntoView(); }
  else show(1);
})();
