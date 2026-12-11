/* "Ask us a question" widget. Desktop: floating button bottom-right. Mobile: a block above the footer plus a footer link.
   Posts to /api/account?action=contact-inquiry, which emails the club inbox. The chat panel (action=chat) answers from the FAQ. Plain CSS, no dependencies. */
(function () {
  if (window.__macContact) return; window.__macContact = true;
  var css = '\
.mac-ask-fab{position:fixed;right:max(20px,calc((100vw - 72rem)/2 + 24px));bottom:20px;z-index:60;display:none;align-items:center;gap:10px;background:#D9A441;color:#08080A;border:0;border-radius:999px;padding:14px 18px;font:700 13px/1 Oswald,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.45)}\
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
.mac-chat{position:fixed;right:max(20px,calc((100vw - 72rem)/2 + 24px));bottom:84px;z-index:100;width:380px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 110px);display:none;flex-direction:column;background:#111114;color:#F4F4F6;border:1px solid rgba(217,164,65,.5);border-radius:2px;box-shadow:0 10px 36px rgba(0,0,0,.55);font-family:Inter,Arial,sans-serif}\
.mac-chat.on{display:flex}\
@media(max-width:767px){.mac-chat{inset:0;right:0;bottom:0;width:auto;max-width:none;height:auto;max-height:none;border-radius:0}}\
.mac-chat header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid #2a2a32}\
.mac-chat header b{font:700 17px/1 Oswald,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase}\
.mac-chat header button{background:none;border:0;color:#9A9AA3;font-size:26px;line-height:1;cursor:pointer}\
.mac-chat .log{flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}\
.mac-chat .b{max-width:88%;padding:9px 12px;border-radius:2px;font-size:14px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}\
.mac-chat .b.bot{align-self:flex-start;background:#1c1c22;border:1px solid #2a2a32}\
.mac-chat .b.me{align-self:flex-end;background:#D9A441;color:#08080A}\
.mac-chat .chips{display:flex;flex-wrap:wrap;gap:6px}\
.mac-chat .stages{display:flex;gap:4px;width:100%;margin-bottom:2px}\
.mac-chat .stages button{flex:1;border-radius:2px;padding:6px 4px;font-size:11px;color:#9A9AA3;border-color:#3a3a44}\
.mac-chat .stages button[aria-pressed=true]{color:#08080A;background:#D9A441;border-color:#D9A441}\
.mac-chat .chips .cta{background:#D9A441;color:#08080A;border-color:#D9A441}\
.mac-chat .chips .ghost{color:#9A9AA3;border-color:#3a3a44}\
.mac-chat .chips button{background:#08080A;color:#D9A441;border:1px solid rgba(217,164,65,.5);border-radius:999px;padding:7px 11px;font:600 12px Inter,Arial,sans-serif;cursor:pointer}\
.mac-chat form{display:flex;gap:8px;padding:10px 14px;border-top:1px solid #2a2a32}\
.mac-chat form input{flex:1;min-width:0;background:#08080A;color:#F4F4F6;border:1px solid #3a3a44;border-radius:2px;padding:11px 12px;font:15px Inter,Arial,sans-serif}\
.mac-chat form button{background:#D9A441;color:#08080A;border:0;border-radius:2px;padding:0 16px;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer}\
.mac-chat form button:disabled{opacity:.5}\
.mac-chat footer{display:flex;justify-content:space-between;gap:8px;padding:0 14px 10px;font-size:11px;color:#9A9AA3}\
.mac-chat footer a,.mac-chat footer button{background:none;border:0;padding:0;color:#D9A441;font:600 12px Inter,Arial,sans-serif;text-decoration:underline;cursor:pointer}\
.mac-chat .hand{align-self:stretch;display:flex;flex-direction:column;gap:6px;border:1px solid rgba(217,164,65,.5);padding:10px}\
.mac-chat .hand input{background:#08080A;color:#F4F4F6;border:1px solid #3a3a44;border-radius:2px;padding:10px;font:14px Inter,Arial,sans-serif}\
.mac-chat .hand button{background:#D9A441;color:#08080A;border:0;border-radius:2px;padding:10px;font:700 12px Oswald,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer}\
.mac-ask-hp{position:absolute;left:-9999px;height:0;width:0;opacity:0}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var page = (location.pathname.replace(/^\//, '') || 'home').slice(0, 60);
  var fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'mac-ask-fab'; fab.setAttribute('aria-label', 'Questions? Get more info');
  fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z"/></svg><span class="lbl">Questions? Ask us</span>';
  document.body.appendChild(fab);

  var ov = document.createElement('div'); ov.className = 'mac-ask-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'macAskTitle');
  ov.innerHTML = '<div class="mac-ask-card"><button type="button" class="close" aria-label="Close">&times;</button>\
<h2 id="macAskTitle">Questions? Ask us</h2><p class="sub">Tell us a little about you and what you would like to know. We reply by email.</p>\
<div id="macAskDone" hidden></div>\
<form id="macAskForm" novalidate>\
<label for="macAskName">Your name</label><input id="macAskName" type="text" autocomplete="given-name" maxlength="80" required>\
<label for="macAskEmail">Email</label><input id="macAskEmail" type="email" autocomplete="email" maxlength="160" required>\
<label for="macAskPhone">Mobile phone (optional)</label><input id="macAskPhone" type="tel" autocomplete="tel" maxlength="25">\
<fieldset><legend>Can we text you?</legend><div class="pills"><label><input type="radio" name="macAskText" value="yes"> Yes</label><label><input type="radio" name="macAskText" value="no"> No</label></div></fieldset>\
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
  function open() { last = document.activeElement; showForm(); ov.classList.add('on'); setTimeout(function () { $('macAskName').focus(); }, 30); }
  var redirectTimer = null;
  function showForm() { clearInterval(redirectTimer); $('macAskDone').hidden = true; $('macAskForm').hidden = false; ov.querySelector('.sub').hidden = false; }
  // Replaces the form with a clear "sent" screen, then forwards to the enroll page (first month free).
  var ENROLL = '/join?utm_source=website_question&utm_campaign=ask-form&welcome=ask';
  function showDone(name, email) {
    var done = $('macAskDone'), first = String(name || '').trim().split(/\s+/)[0] || 'there', secs = 8;
    try { sessionStorage.setItem('mac_ask_name', String(name || '')); sessionStorage.setItem('mac_ask_email', String(email || '')); } catch (x) {}
    $('macAskForm').hidden = true; ov.querySelector('.sub').hidden = true;
    done.innerHTML = '<div style="text-align:center"><div style="width:52px;height:52px;margin:6px auto 10px;border-radius:50%;background:#D9A441;color:#08080A;font:700 30px/52px Oswald,Arial,sans-serif">&#10003;</div>\
<h2 style="margin:0 0 6px">Message sent</h2><p style="margin:0 0 4px;font-size:14px;color:#F4F4F6">Thanks, <span id="macDoneName"></span>. Greg will reply to <strong id="macDoneEmail"></strong>.</p>\
<p style="margin:0 0 14px;font-size:13px;color:#9A9AA3">Check your spam folder if you do not see it. It often lands there.</p></div>\
<div style="border:1px solid rgba(217,164,65,.5);background:rgba(217,164,65,.08);padding:14px;text-align:center"><div style="font:700 11px Inter,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D9A441">Try it free</div>\
<p style="margin:6px 0 12px;font-size:14px;color:#F4F4F6"><strong>Your 30-day free trial</strong> is applied automatically. No code needed.</p>\
<a class="mac-ask-btn" id="macDoneGo" href="' + ENROLL + '" style="display:block;text-decoration:none;box-sizing:border-box">Start my free trial</a>\
<p style="margin:10px 0 0;font-size:12px;color:#9A9AA3" id="macDoneTimer"></p><button type="button" id="macDoneStay" style="background:none;border:0;color:#D9A441;text-decoration:underline;font:600 12px Inter,Arial,sans-serif;cursor:pointer;margin-top:4px">Stay on this page</button></div>';
    $('macDoneName').textContent = first; $('macDoneEmail').textContent = email;
    done.hidden = false;
    var t = $('macDoneTimer'); t.textContent = 'Taking you there in ' + secs + '...';
    redirectTimer = setInterval(function () { secs--; if (secs <= 0) { clearInterval(redirectTimer); location.href = ENROLL; } else t.textContent = 'Taking you there in ' + secs + '...'; }, 1000);
    $('macDoneStay').addEventListener('click', function () { clearInterval(redirectTimer); t.textContent = ''; this.hidden = true; });
  }
  function close() { ov.classList.remove('on'); if (last && last.focus) last.focus(); }
  fab.addEventListener('click', open);
  ov.querySelector('.close').addEventListener('click', close);
  ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ov.classList.contains('on')) close(); });
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-mac-ask]'); if (t) { e.preventDefault(); if (typeof openChat === 'function') openChat(); else open(); } });

  $('macAskForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var note = $('macAskNote'), go = $('macAskGo');
    var say = function (t, ok) { note.textContent = t; note.style.color = ok ? '#D9A441' : '#fca5a5'; };
    var body = { name: $('macAskName').value, email: $('macAskEmail').value, phone: $('macAskPhone').value, textOk: pick('macAskText'), gender: pick('macAskGender'), age: $('macAskAge').value,
      local: pick('macAskLocal'), athlete: pick('macAskAthlete'), message: $('macAskMsg').value, website: $('macAskHp').value, page: page };
    if (!body.name.trim()) { say('Add your name.', false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email.trim())) { say('Enter a valid email so we can reply.', false); return; }
    if (!body.message.trim()) { say('Tell us what you would like to know.', false); return; }
    if (body.textOk === 'yes' && body.phone.replace(/\D/g, '').length < 10) { say('Add your mobile number so we can text you, or choose No.', false); return; }
    go.disabled = true; go.textContent = 'Sending...';
    fetch('/api/account?action=contact-inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        go.disabled = false; go.textContent = 'Send';
        if (r.ok) { say('', true); showDone(body.name, body.email.trim()); $('macAskForm').reset(); try { if (typeof gtag === 'function') gtag('event', 'contact_inquiry', { page: page }); } catch (x) {} }
        else say(r.j.message || 'Could not send. Try again.', false);
      })
      .catch(function () { go.disabled = false; go.textContent = 'Send'; say('Could not send. Try again.', false); });
  });

  // ---- FAQ chatbot: answers from the club FAQ through /api/account?action=chat; "Email Greg instead" opens the form above ----
  var chat = document.createElement('div'); chat.className = 'mac-chat'; chat.setAttribute('role', 'dialog'); chat.setAttribute('aria-label', 'Ask about the club');
  chat.innerHTML = '<header><b>Ask about the club</b><button type="button" class="x" aria-label="Close chat">&times;</button></header>\
<div class="log" id="macChatLog" aria-live="polite"></div>\
<form id="macChatForm" autocomplete="off"><input id="macChatIn" maxlength="1000" placeholder="Type your question" aria-label="Your question"><button type="submit" id="macChatGo">Send</button></form>\
<footer><span>Automated answers from our FAQ.</span><button type="button" id="macChatMail">Email Greg instead</button></footer>';
  document.body.appendChild(chat);
  var log = chat.querySelector('#macChatLog'), history = [], busy = false, started = false;
  function bubble(text, who) { var d = document.createElement('div'); d.className = 'b ' + who; d.textContent = text; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; }
  // Guided path: Discover -> Value -> Offer -> Join. Common questions get instant, pre-written answers (short and always accurate);
  // anything typed goes to the FAQ assistant. Fresh prompts return after every answer.
  var STAGES = [
    { name: 'Discover', chips: ['How does it work?', 'Who is it for?', 'What sports do you play?', 'Where do you play?'] },
    { name: 'Value', chips: ['How do I find games?', 'Can I bring a friend?', 'What are the membership rules?'] },
    { name: 'Offer', chips: ['What does it cost?', 'Is there a free trial?', 'How do I cancel?'] }
  ];
  var stage = 0, tray = null, asked = {};
  var ANSWERS = {
    'How does it work?': 'Captains post pickup games. Members get an alert with the open spots, tap "I\'m in" in their account, and the Captain checks you in when you arrive. Sport, place and time are for members only.',
    'Who is it for?': 'Former athletes who want to play at their own level. High school, college, club or military experience. Take the quick qualifier to see if you fit.',
    'What sports do you play?': '15 pickup sports, including flag football, softball, basketball, soccer, sand volleyball, pickleball, ultimate frisbee, disc golf, running and weighted-vest rucks. Captains pick the game.',
    'Where do you play?': 'In and around Mansfield, TX. Exact locations and times are shown to members only.',
    'How do I find games?': 'Log in to your member account with a one-tap email link. Upcoming pickups lists each game and its open spots. Tap "I\'m in" to reserve yours.',
    'Can I bring a friend?': 'Yes. Your friend signs up through your referral link so they count on the roster and sign the waiver. No drop-ins.',
    'What are the membership rules?': '1) Run a 13-minute mile. It earns the Badass Badge and is not required to join. 2) Stay active about 2 times per month on average. A pickup game counts. 3) Be a good teammate. Egos stay home.',
    'What does it cost?': '$7.99 per month, or $79.99 per year. Monthly memberships start with a 30-day free trial.',
    'Is there a free trial?': 'Yes. Monthly memberships start with a 30-day free trial, applied automatically at checkout.',
    'How do I cancel?': 'Cancel anytime from your member account under Membership & billing. Your access ends at the end of your current billing period. Your first 30 days are a free trial, and payments after the trial are not refundable.'
  };
  function clearTray() { if (tray) { tray.remove(); tray = null; } }
  function nextChips() {
    var out = [];
    STAGES.forEach(function (st) { st.chips.forEach(function (q) { if (!asked[q] && out.length < 3) out.push(q); }); });
    return out;
  }
  function showTray() {
    clearTray();
    tray = document.createElement('div'); tray.className = 'chips';
    var add = function (label, fn, cls) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.onclick = fn; tray.appendChild(b); };
    nextChips().forEach(function (q) { add(q, function () { ask(q); }); });
    add('Join the club', function () { try { if (typeof gtag === 'function') gtag('event', 'chat_to_join'); } catch (x) {} location.href = '/join'; }, 'cta');
    log.appendChild(tray); log.scrollTop = log.scrollHeight;
  }
  function ask(q) {
    asked[q] = 1; clearTray(); bubble(q, 'me'); bubble(ANSWERS[q], 'bot'); showTray();
  }
  function startChat() {
    if (started) return; started = true;
    bubble('Questions about the club? Tap one below or type your own.', 'bot');
    showTray();
  }
  function openChat() { last = document.activeElement; chat.classList.add('on'); startChat(); setTimeout(function () { chat.querySelector('#macChatIn').focus(); }, 30); try { if (typeof gtag === 'function') gtag('event', 'chat_open', { page: page }); } catch (x) {} }
  function closeChat() { chat.classList.remove('on'); if (last && last.focus) last.focus(); }
  // The bot could not answer: collect an email (and optional first name) and send the question to the club inbox.
  function handoff(question) {
    var f = document.createElement('form'); f.className = 'hand';
    f.innerHTML = '<input type="text" maxlength="80" placeholder="First name (optional)" aria-label="First name" autocomplete="given-name"><input type="email" maxlength="160" required placeholder="Your email" aria-label="Your email" autocomplete="email"><button type="submit">Send my question to the club</button>';
    log.appendChild(f); log.scrollTop = log.scrollHeight;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var ins = f.querySelectorAll('input'), nm = ins[0].value.trim(), em = ins[1].value.trim(), b = f.querySelector('button');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { ins[1].focus(); return; }
      b.disabled = true; b.textContent = 'Sending...';
      fetch('/api/account?action=contact-inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm || 'Chat visitor', email: em, message: question, page: 'chat', website: '' }) })
        .then(function (r) { if (!r.ok) throw 0; f.remove(); bubble('Sent. The club will reply to ' + em + ' within 24 hours. Check spam if you do not see it.', 'bot'); try { if (typeof gtag === 'function') gtag('event', 'contact_inquiry', { page: 'chat' }); } catch (x) {} })
        .catch(function () { b.disabled = false; b.textContent = 'Send my question to the club'; bubble('Could not send. Try again, or use "Email Greg instead".', 'bot'); });
    });
  }
  function send(text) {
    text = String(text || '').trim(); if (!text || busy) return;
    if (text.length > 1000) { bubble('Keep it under 1000 characters, or use "Email Greg instead".', 'bot'); return; }
    busy = true; chat.querySelector('#macChatGo').disabled = true;
    clearTray(); bubble(text, 'me'); history.push({ role: 'user', content: text });
    var wait = bubble('...', 'bot');
    fetch('/api/account?action=chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-10) }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        var t = r.ok && r.j.reply ? r.j.reply : (r.j.message || 'I could not answer that just now. Please use "Email Greg instead".');
        wait.textContent = t; if (r.ok) history.push({ role: 'assistant', content: t }); else history.pop();
        if (r.ok && r.j.handoff) handoff(text);
      })
      .catch(function () { wait.textContent = 'I could not answer that just now. Please use "Email Greg instead".'; history.pop(); })
      .then(function () { busy = false; chat.querySelector('#macChatGo').disabled = false; showTray(); chat.querySelector('#macChatIn').focus(); });
  }
  chat.querySelector('#macChatForm').addEventListener('submit', function (e) { e.preventDefault(); var i = chat.querySelector('#macChatIn'); var v = i.value; i.value = ''; send(v); });
  chat.querySelector('.x').addEventListener('click', closeChat);
  chat.querySelector('#macChatMail').addEventListener('click', function () { chat.classList.remove('on'); open(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && chat.classList.contains('on')) closeChat(); });
  fab.removeEventListener('click', open);
  fab.addEventListener('click', function () { if (chat.classList.contains('on')) closeChat(); else openChat(); });

  // Mobile: a block just above the footer (the floating button is desktop only), plus a link inside the footer.
  var footer = document.querySelector('footer');
  if (footer && footer.parentNode) {
    var blk = document.createElement('section'); blk.className = 'mac-ask-block';
    blk.innerHTML = '<h3>Questions?</h3><p>Ask about how the club works, or email Greg and he replies.</p><button type="button" class="mac-ask-btn" data-mac-ask>Ask a question</button>';
    footer.parentNode.insertBefore(blk, footer);
  }
})();
