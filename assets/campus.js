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
