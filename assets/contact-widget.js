/* "Ask us a question" widget. Desktop: floating button bottom-right. Mobile: a block above the footer plus a footer link.
   Posts to /api/account?action=contact-inquiry, which emails the club inbox. Plain CSS, no dependencies. */
(function () {
  if (window.__macContact) return; window.__macContact = true;
  var css = '\
.mac-ask-fab{position:fixed;right:20px;bottom:20px;z-index:60;display:none;align-items:center;gap:10px;background:#D9A441;color:#08080A;border:0;border-radius:999px;padding:14px 18px;font:700 13px/1 Oswald,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.45)}\
.mac-ask-fab:hover,.mac-ask-fab:focus-visible{background:#F5B841}\
.mac-ask-fab svg{width:20px;height:20px;flex:none}\
.mac-ask-fab .lbl{max-width:0;overflow:hidden;white-space:nowrap;transition:max-width .25s ease}\
.mac-ask-fab:hover .lbl,.mac-ask-fab:focus-visible .lbl{max-width:180px}\
@media(min-width:768px){.mac-ask-fab{display:flex}.mac-ask-block{display:none!important}}\
.mac-ask-block{background:#111114;border:1px solid rgba(217,164,65,.35);border-radius:2px;margin:24px 16px;padding:20px;text-align:center;font-family:Inter,Arial,sans-serif}\
.mac-ask-block h3{margin:0 0 6px;font:700 22px/1.1 Oswald,Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:#F4F4F6}\
.mac-ask-block p{margin:0 0 14px;font-size:14px;color:#9A9AA3}\
.mac-ask-btn{background:#D9A441;color:#08080A;border:0;border-radius:2px;padding:13px 20px;font:700 13px/1 Oswald,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;width:100%}\
.mac-ask-ov{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.7);display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:16px}\
.mac-ask-ov.on{display:flex}\
.mac-ask-card{background:#111114;color:#F4F4F6;border:1px solid rgba(217,164,65,.5);border-radius:2px;width:100%;max-width:460px;margin:auto;padding:20px;font-family:Inter,Arial,sans-serif}\
.mac-ask-card h2{margin:0 0 4px;font:700 24px/1.1 Oswald,Arial,sans-serif;text-transform:uppercase;letter-spacing:.04em}\
.mac-ask-card .sub{margin:0 0 14px;font-size:13px;color:#9A9AA3}\
.mac-ask-card label,.mac-ask-card legend{display:block;margin:12px 0 4px;font:700 11px/1.2 Inter,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D9A441}\
.mac-ask-card input[type=text],.mac-ask-card input[type=email],.mac-ask-card input[type=tel],.mac-ask-card select,.mac-ask-card textarea{width:100%;box-sizing:border-box;background:#08080A;color:#F4F4F6;border:1px solid #3a3a44;border-radius:2px;padding:11px 12px;font:15px Inter,Arial,sans-serif}\
.mac-ask-card textarea{min-height:96px;resize:vertical}\
.mac-ask-card fieldset{border:0;margin:0;padding:0}\
.mac-ask-card .pills{display:flex;gap:8px;flex-wrap:wrap}\
.mac-ask-card .pills label{margin:0;display:flex;align-items:center;gap:6px;border:1px solid #3a3a44;border-radius:2px;padding:9px 14px;color:#F4F4F6;font:600 14px Inter,Arial,sans-serif;letter-spacing:0;text-transform:none;cursor:pointer}\
.mac-ask-card .pills input{accent-color:#D9A441}\
.mac-ask-card .row{display:flex;gap:10px}.mac-ask-card .row>div{flex:1;min-width:0}\
.mac-ask-card .go{margin-top:16px}\
.mac-ask-card .close{float:right;background:none;border:0;color:#9A9AA3;font-size:26px;line-height:1;cursor:pointer}\
.mac-ask-card .msg{margin:12px 0 0;min-height:1.2em;font-size:14px}\
.mac-ask-hp{position:absolute;left:-9999px;height:0;width:0;opacity:0}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var page = (location.pathname.replace(/^\//, '') || 'home').slice(0, 60);
  var fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'mac-ask-fab'; fab.setAttribute('aria-label', 'Questions? Get more info');
  fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z"/></svg><span class="lbl">Questions? Ask us</span>';
  document.body.appendChild(fab);

  var ov = document.createElement('div'); ov.className = 'mac-ask-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'macAskTitle');
  ov.innerHTML = '<div class="mac-ask-card"><button type="button" class="close" aria-label="Close">&times;</button>\
<h2 id="macAskTitle">Questions? Ask Greg</h2><p class="sub">Tell us a little about you and what you would like to know. We reply by email.</p>\
<form id="macAskForm" novalidate>\
<label for="macAskName">Your name</label><input id="macAskName" type="text" autocomplete="given-name" maxlength="80" required>\
<label for="macAskEmail">Email</label><input id="macAskEmail" type="email" autocomplete="email" maxlength="160" required>\
<label for="macAskPhone">Phone (optional)</label><input id="macAskPhone" type="tel" autocomplete="tel" maxlength="25">\
<fieldset><legend>Gender</legend><div class="pills"><label><input type="radio" name="macAskGender" value="male"> Male</label><label><input type="radio" name="macAskGender" value="female"> Female</label></div></fieldset>\
<label for="macAskAge">Age</label><select id="macAskAge"><option value="">Choose</option><option>20s</option><option>30s</option><option>40s</option><option>50s</option><option>60s</option></select>\
<fieldset><legend>Live or work in or near Mansfield?</legend><div class="pills"><label><input type="radio" name="macAskLocal" value="yes"> Yes</label><label><input type="radio" name="macAskLocal" value="no"> No</label></div></fieldset>\
<fieldset><legend>Played competitive sports (high school, college, club or military)?</legend><div class="pills"><label><input type="radio" name="macAskAthlete" value="yes"> Yes</label><label><input type="radio" name="macAskAthlete" value="no"> No</label></div></fieldset>\
<label for="macAskMsg">What would you like to know?</label><textarea id="macAskMsg" maxlength="1500" required></textarea>\
<input class="mac-ask-hp" id="macAskHp" tabindex="-1" autocomplete="off" aria-hidden="true">\
<button type="submit" class="mac-ask-btn go" id="macAskGo">Send</button><p class="msg" id="macAskNote" role="status" aria-live="polite"></p>\
</form></div>';
  document.body.appendChild(ov);

  var $ = function (id) { return document.getElementById(id); };
  var last = null;
  function pick(name) { var el = ov.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : ''; }
  function open() { last = document.activeElement; ov.classList.add('on'); setTimeout(function () { $('macAskName').focus(); }, 30); }
  function close() { ov.classList.remove('on'); if (last && last.focus) last.focus(); }
  fab.addEventListener('click', open);
  ov.querySelector('.close').addEventListener('click', close);
  ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ov.classList.contains('on')) close(); });
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-mac-ask]'); if (t) { e.preventDefault(); open(); } });

  $('macAskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var note = $('macAskNote'), go = $('macAskGo');
    var say = function (t, ok) { note.textContent = t; note.style.color = ok ? '#D9A441' : '#fca5a5'; };
    var body = { name: $('macAskName').value, email: $('macAskEmail').value, phone: $('macAskPhone').value, gender: pick('macAskGender'), age: $('macAskAge').value,
      local: pick('macAskLocal'), athlete: pick('macAskAthlete'), message: $('macAskMsg').value, website: $('macAskHp').value, page: page };
    if (!body.name.trim()) { say('Add your name.', false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email.trim())) { say('Enter a valid email so we can reply.', false); return; }
    if (!body.message.trim()) { say('Tell us what you would like to know.', false); return; }
    go.disabled = true; go.textContent = 'Sending...';
    fetch('/api/account?action=contact-inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        go.disabled = false; go.textContent = 'Send';
        if (r.ok) { say('Thanks. Greg will reply by email. Check your spam folder if you do not see it, since it often lands there.', true); $('macAskForm').reset(); try { if (typeof gtag === 'function') gtag('event', 'contact_inquiry', { page: page }); } catch (x) {} }
        else say(r.j.message || 'Could not send. Try again.', false);
      })
      .catch(function () { go.disabled = false; go.textContent = 'Send'; say('Could not send. Try again.', false); });
  });

  // Mobile: a block just above the footer (the floating button is desktop only), plus a link inside the footer.
  var footer = document.querySelector('footer');
  if (footer && footer.parentNode) {
    var blk = document.createElement('section'); blk.className = 'mac-ask-block';
    blk.innerHTML = '<h3>Questions?</h3><p>Ask Greg anything about how the club works. He replies by email.</p><button type="button" class="mac-ask-btn" data-mac-ask>Get more info</button>';
    footer.parentNode.insertBefore(blk, footer);
  }
})();
