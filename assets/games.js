// Games tab, game page and group chat for the member portal. Loaded by portal.html after its own script.
// portal.html hands over its state and a few helpers through window.MacPortal; everything here renders with textContent
// (never innerHTML for member text), so a message can never inject markup.
(function () {
  'use strict';
  const TZ = 'America/Chicago';
  const GAME_MINUTES = 90;            // how long a game runs (a game moves to Past 90 minutes after it starts)
  const UNREAD_POLL_MS = 30000;       // nav badge summary, visible tab only
  const CHAT_POLL_MS = 5000;          // open chat, visible tab only
  const FULL_SYNC_EVERY = 6;          // every 6th chat poll is a full refresh (pins and deletions by others)
  const MAX_BODY = 1000;
  const QUICK = ['Running late', 'Need a ride', 'Bringing gear'];
  const A = '/api/events?action=';
  const $ = id => document.getElementById(id);

  let P = null, S = null;             // portal bridge, portal state
  let filter = 'upcoming';
  let view = { name: 'list', id: null };
  let unreadTimer = null;

  // ---------- tiny helpers ----------
  function h(tag, props, kids) {
    const n = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === false || v == null) return;
      if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(k => k && n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k));
    return n;
  }
  const NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    chat: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z',
    bell: 'M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zm-2 15a2 2 0 0 0 4 0',
    pin: 'M9 3h6l-1 6 3 3v2h-4v6l-1 1-1-1v-6H7v-2l3-3z',
    back: 'M15 5l-7 7 7 7',
    send: 'M4 12l16-8-6 16-3-7z',
    close: 'M6 6l12 12M18 6L6 18',
    mappin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  };
  function icon(name, size) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 20); s.setAttribute('height', size || 20);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name]); s.appendChild(p);
    return s;
  }
  async function call(method, url, data) {
    const opt = { method, credentials: 'same-origin', headers: {} };
    if (data !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(data); }
    try {
      const r = await fetch(url, opt);
      if (r.status === 204) return { ok: true, status: 204, body: null };
      let j = {}; try { j = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, body: j };
    } catch (e) { return { ok: false, status: 0, body: { message: 'No connection. Try again.' } }; }
  }
  // Toast with an optional action button (used for "Reservation cancelled · Undo").
  function toast(text, action, ms) {
    let box = $('toastbox');
    if (!box) { box = h('div', { id: 'toastbox', class: 'toastbox', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(box); }
    const t = h('div', { class: 'toast gtoast' }, [h('span', { text })]);
    const kill = () => t.remove();
    if (action) t.appendChild(h('button', { type: 'button', class: 'toastact', text: action.label, onclick: () => { kill(); action.run(); } }));
    box.appendChild(t); setTimeout(kill, ms || (action ? 5000 : 4500));
  }

  // ---------- dates ----------
  const dayKey = d => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
  const ymd = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
  const addDays = (k, n) => { const d = ymd(k); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = k => ymd(k).getUTCDay();
  const clock = d => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayLabel = k => `${DOWS[dow(k)]} ${MONS[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8))}`;      // "Sat Dec 19"
  const whenLine = d => `${dayLabel(dayKey(d))} · ${clock(d)}`;                                          // "Sat Dec 19 · 2:30 PM"
  // The Saturday of the weekend a day belongs to (Sunday belongs to the Saturday before it; weekdays to the coming one).
  const weekendOf = k => { const w = dow(k); return w === 0 ? addDays(k, -1) : addDays(k, 6 - w); };
  const weekendLabel = (k, today) => {
    const diff = Math.round((ymd(k) - ymd(weekendOf(today))) / 86400000);
    return diff <= 0 ? 'THIS WEEKEND' : diff === 7 ? 'NEXT WEEKEND' : 'WEEKEND OF ' + MONS[Number(k.slice(5, 7)) - 1].toUpperCase() + ' ' + Number(k.slice(8));
  };
  const badgeText = n => (n > 9 ? '9+' : String(Math.max(0, Number(n) || 0)));

  // ---------- game data ----------
  const spotsLeft = ev => ev.capacity ? Math.max(ev.capacity - ev.going, 0) : null;
  const subsLeft = ev => ev.sub_spots ? Math.max(ev.sub_spots - (ev.subs || []).length, 0) : 0;
  const upcoming = () => (S.events || []).slice().sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const findUp = id => (S.events || []).find(e => Number(e.id) === Number(id));
  const findPast = id => (S.past || []).find(e => Number(e.id) === Number(id));
  const hostedIds = () => new Set((S.mine || []).map(m => Number(m.id)));
  const unreadOf = id => (S.chat.unread.perGame[id] || S.chat.unread.perGame[String(id)] || 0);
  const totalOf = id => S.chat.counts[id] || S.chat.counts[String(id)] || 0;
  const spotsMeta = ev => { const n = spotsLeft(ev); return n === null ? 'Open' : n > 0 ? n + (n === 1 ? ' spot' : ' spots') : 'Full'; };
  const roleWord = r => r === 'sub' ? 'Sub' : r === 'wait' ? 'Waitlist' : 'Reserved';
  const initials = name => String(name || '?').replace(/\./g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('') || '?';

  // ---------- nav badges and unread polling ----------
  function paintBadges() {
    const total = S.chat.unread.total || 0;
    ['badgeGames', 'badgeSchedule'].forEach(id => {
      const b = $(id); if (!b) return;
      b.hidden = total <= 0; b.textContent = badgeText(total);
      const btn = b.closest('button'); if (btn) btn.setAttribute('aria-label', (id === 'badgeGames' ? 'Games' : 'Schedule') + (total > 0 ? ', ' + total + ' unread' : ''));
    });
  }
  function setUnread(u) {
    S.chat.unread = { total: u.total || 0, perGame: u.perGame || {} };
    paintBadges();
    if (view.name === 'list' && !$('portal').hidden && P.curTab() === 'games') renderList();
  }
  function bumpLocalRead(id) {
    const per = S.chat.unread.perGame, n = per[id] || per[String(id)] || 0;
    if (!n) return;
    delete per[id]; delete per[String(id)];
    S.chat.unread.total = Math.max(0, S.chat.unread.total - n); paintBadges();
  }
  async function refreshUnread() {
    if (!S || document.visibilityState !== 'visible') return;
    const wantCounts = P.curTab() === 'games' && view.name === 'list';
    const r = await call('GET', A + 'chat-unread' + (wantCounts ? '&counts=1' : ''));
    if (!r.ok) return;
    if (r.body.counts) S.chat.counts = r.body.counts;
    setUnread(r.body);
  }
  function startUnreadPolling() { stopUnreadPolling(); if (document.visibilityState === 'visible') unreadTimer = setInterval(refreshUnread, UNREAD_POLL_MS); }
  function stopUnreadPolling() { if (unreadTimer) { clearInterval(unreadTimer); unreadTimer = null; } }
  document.addEventListener('visibilitychange', () => {
    if (!S) return;
    if (document.visibilityState === 'visible') { refreshUnread(); startUnreadPolling(); chatVisibilityChanged(true); }
    else { stopUnreadPolling(); chatVisibilityChanged(false); }
  });
  window.addEventListener('focus', () => { if (S) refreshUnread(); });

  // ---------- Games list ----------
  function chips() {
    const perGame = S.chat.unread.perGame;
    const unreadGames = Object.keys(perGame).filter(k => perGame[k] > 0).length;
    const defs = [['upcoming', 'Upcoming'], ['unread', 'Unread' + (unreadGames ? ' ' + unreadGames : '')], ['mine', 'Mine'], ['past', 'Past']];
    return h('div', { class: 'gchips', role: 'group', 'aria-label': 'Filter games' }, defs.map(([k, label]) =>
      h('button', { type: 'button', class: 'gchip' + (filter === k ? ' on' : ''), 'aria-pressed': String(filter === k), text: label, onclick: () => { filter = k; renderList(); } })));
  }
  function upRow(ev) {
    const unread = unreadOf(ev.id), total = totalOf(ev.id), k = dayKey(ev.starts_at);
    const meta = [clock(ev.starts_at), ev.going + ' in', spotsMeta(ev)].concat(ev.me ? [roleWord(ev.my_role)] : []).join(' · ');
    const b = h('button', { type: 'button', class: 'grow' + (unread ? ' unread' : ''), 'data-game': ev.id,
      'aria-label': `${ev.sport}, ${dayLabel(k)}, ${meta}, ${unread ? unread + ' unread messages' : total + ' messages'}`, onclick: () => open(ev.id) }, [
      h('span', { class: 'gdate' }, [h('b', { text: DOWS[dow(k)].toUpperCase() }), h('span', { text: String(Number(k.slice(8))) })]),
      h('span', { class: 'gmain' }, [h('span', { class: 'gtitle', text: ev.sport }), h('span', { class: 'gmeta', text: meta })]),
      h('span', { class: 'gchat' + (unread ? ' hot' : '') }, [icon('chat', 18), h('span', { class: 'gcount', text: String(unread || total) })]),
    ]);
    return b;
  }
  function pastRow(p) {
    const k = dayKey(p.starts_at), played = p.attended || p.going || 0;
    const rating = p.avgStars ? ` · ${Number(p.avgStars).toFixed(1)} rating` : '';
    const main = h('button', { type: 'button', class: 'grow past', 'data-game': p.id, 'aria-label': `${p.sport}, ${dayLabel(k)}, ${played} played${rating}`, onclick: () => open(p.id) }, [
      h('span', { class: 'gdate' }, [h('b', { text: DOWS[dow(k)].toUpperCase() }), h('span', { text: String(Number(k.slice(8))) })]),
      h('span', { class: 'gmain' }, [h('span', { class: 'gtitle', text: p.sport }), h('span', { class: 'gmeta', text: `${played} played${rating}` })]),
      h('span', { class: 'gchat' }, [icon('chat', 18), h('span', { class: 'gcount', text: String(totalOf(p.id)) })]),
    ]);
    const wrap = h('div', { class: 'gwrap' }, [main]);
    if (p.hosted) wrap.appendChild(h('button', { type: 'button', class: 'goldlink', text: 'Run it again', onclick: () => { P.duplicate(p); P.showTab('captain'); } }));
    else if (p.joined) {
      const link = h('button', { type: 'button', class: 'goldlink', 'aria-pressed': String(Boolean(p.myAgain)), text: p.myAgain ? 'You asked to do this again' : 'Do this again' });
      link.onclick = async () => {
        const want = !p.myAgain, r = await call('POST', A + 'rate', { id: p.id, again: want });
        if (r.ok) { p.myAgain = want; link.textContent = want ? 'You asked to do this again' : 'Do this again'; link.setAttribute('aria-pressed', String(want)); }
        else toast(r.body.message || 'Could not save.');
      };
      wrap.appendChild(link);
    }
    return wrap;
  }
  function renderList() {
    const root = $('gamesRoot'); if (!root) return;
    view = { name: 'list', id: null };
    root.textContent = '';
    root.appendChild(h('h1', { class: 'gtitleh', text: 'Games.' }));
    root.appendChild(chips());
    const box = h('div', { class: 'glist' }); root.appendChild(box);
    const mineIds = hostedIds();
    if (filter === 'past') {
      const list = S.past || [];
      if (!list.length) box.appendChild(h('p', { class: 'sub', text: 'No past games yet.' }));
      list.forEach(p => box.appendChild(pastRow(p)));
      return;
    }
    let list = upcoming();
    if (filter === 'unread') list = list.filter(e => unreadOf(e.id) > 0);
    if (filter === 'mine') list = list.filter(e => e.me || mineIds.has(Number(e.id)));
    if (!list.length) {
      box.appendChild(h('p', { class: 'sub', text: filter === 'unread' ? 'Nothing unread.' : filter === 'mine' ? 'You have no reservations yet.' : "No games scheduled yet. You'll get an email when one is posted." }));
      return;
    }
    const today = dayKey(new Date()); let lastWeekend = '';
    list.forEach(ev => {
      const wk = weekendOf(dayKey(ev.starts_at));
      if (wk !== lastWeekend) { lastWeekend = wk; box.appendChild(h('h2', { class: 'ghead', text: weekendLabel(wk, today) })); }
      box.appendChild(upRow(ev));
    });
  }

  // ---------- reservation (one tap, optimistic) ----------
  async function setReservation(ev, want) {
    if (ev.busy) return;
    const snap = { me: ev.me, my_role: ev.my_role, going: ev.going, people: ev.people, subs: ev.subs, waitlist: ev.waitlist, attendees: ev.attendees };
    ev.busy = true;
    if (want) {
      const left = spotsLeft(ev);
      ev.my_role = left === null || left > 0 ? 'player' : subsLeft(ev) ? 'sub' : 'wait';
      if (ev.my_role === 'player') ev.going++;
      ev.me = true;
    } else {
      if (ev.my_role === 'player') ev.going = Math.max(0, ev.going - 1);
      ev.me = false; ev.my_role = null;
    }
    paintGame(ev);
    const r = await call('POST', A + 'rsvp', { e: ev.id, going: want });
    ev.busy = false;
    if (r.ok) {
      Object.assign(ev, { me: r.body.me, my_role: r.body.myRole, going: r.body.going, attendees: r.body.attendees, people: r.body.people, subs: r.body.subs, waitlist: r.body.waitlist });
      if (!want) toast('Reservation cancelled', { label: 'Undo', run: () => setReservation(ev, true) }, 5000);
      else if (ev.my_role === 'sub') toast("You're a sub. If someone drops, you move up.");
      else if (ev.my_role === 'wait') toast("You're on the waitlist. We'll move you up if a spot opens.");
    } else {
      Object.assign(ev, snap);
      toast(r.body.message || 'Could not save your reservation.');
    }
    paintGame(ev);
    if (P.refreshSchedule) P.refreshSchedule();
    afterReservationChange(ev);
    refreshUnread();
  }
  const reserveLabel = ev => {
    if (ev.me) return ev.my_role === 'wait' ? 'Leave waitlist' : ev.my_role === 'sub' ? 'Cancel sub spot' : 'Cancel reservation';
    return spotsLeft(ev) === 0 ? (subsLeft(ev) ? 'Join as sub' : 'Join waitlist') : 'Reserve';
  };

  // ---------- Game page ----------
  let pageGame = null, previewState = null;
  function gameFromAny(id) {
    const up = findUp(id); if (up) return { ev: up, past: false };
    const pa = findPast(id); if (pa) return { ev: Object.assign(pa, { me: pa.joined, going: pa.going }), past: true };
    return null;
  }
  async function open(id, opts) {
    P.showTab('games', true, true);
    try { history.pushState({ g: id }, '', '#g-' + id); } catch (e) {}
    await showGame(id);
    if (opts && opts.chat) openChat(id, { push: true });
    window.scrollTo(0, 0);
  }
  async function showGame(id) {
    const root = $('gamesRoot'); if (!root) return;
    let g = gameFromAny(id);
    view = { name: 'game', id: Number(id) };
    if (!g) {
      root.textContent = ''; root.appendChild(h('p', { class: 'sub', text: 'Loading…' }));
      const r = await call('GET', A + 'chat-get&limit=1&id=' + id);
      if (!r.ok || !r.body.game) { root.textContent = ''; root.appendChild(backBar()); root.appendChild(h('p', { class: 'sub', text: 'This game is not available.' })); return; }
      const gm = r.body.game;
      const ev = { id: gm.id, sport: gm.sport, starts_at: gm.starts_at, location_name: gm.location_name, capacity: gm.capacity, going: gm.going, me: Boolean(gm.my_role), my_role: gm.my_role, people: [], subs: [], waitlist: [], lat: null, lng: null };
      g = { ev, past: new Date(gm.starts_at).getTime() < Date.now() - GAME_MINUTES * 60000 };
      (S.extra = S.extra || {})[id] = ev;
    }
    pageGame = g; previewState = { msgs: [], canPost: false, reason: 'reserve', mode: 'all', loaded: false };
    paintGame(g.ev);
    const r = await call('GET', A + 'chat-get&limit=3&id=' + id);
    if (view.name !== 'game' || view.id !== Number(id)) return;
    if (r.ok) { previewState = { msgs: r.body.messages, canPost: r.body.canPost, reason: r.body.postReason, mode: r.body.mode, phase: r.body.phase, loaded: true, moderator: r.body.moderator }; paintGame(g.ev); }
  }
  function backBar() {
    return h('button', { type: 'button', class: 'gback', 'aria-label': 'Back to games', onclick: () => goBack() }, [icon('back', 22), h('span', { text: 'Games' })]);
  }
  function goBack() {
    if (history.state && (history.state.g || history.state.chat)) { history.back(); return; }
    try { history.replaceState(null, '', '#games'); } catch (e) {}
    renderList(); window.scrollTo(0, 0);
  }
  function bubbleSmall(m, meId) {
    if (m.kind === 'system') return h('div', { class: 'psys', text: m.body });
    const mine = Number(m.authorId) === Number(meId);
    return h('div', { class: 'pbub' + (mine ? ' mine' : '') }, [h('b', { text: mine ? 'You' : m.author }), h('span', { text: m.body })]);
  }
  function paintGame(ev) {
    if (view.name !== 'game' || Number(view.id) !== Number(ev.id)) return;
    const root = $('gamesRoot'); root.textContent = '';
    const past = pageGame && pageGame.past;
    const k = dayKey(ev.starts_at);
    const reserved = Boolean(ev.me);
    const bellBtn = reserved ? h('button', { type: 'button', class: 'gicon', 'aria-label': 'Chat notifications: ' + modeName(previewState.mode), onclick: () => modeSheet(ev.id, previewState.mode, m => { previewState.mode = m; paintGame(ev); }) }, [icon('bell', 22), previewState.mode !== 'all' ? h('i', { class: 'gdot', text: previewState.mode === 'mute' ? '–' : '@' }) : null]) : null;
    root.appendChild(h('div', { class: 'ghdr' }, [
      h('button', { type: 'button', class: 'gicon', 'aria-label': 'Back to games', onclick: goBack }, [icon('back', 22)]),
      h('div', { class: 'ghdrt' }, [h('h1', { class: 'gpagetitle', text: ev.sport }), h('div', { class: 'gpagesub', text: `${whenLine(ev.starts_at)} · ${GAME_MINUTES} min` })]),
      bellBtn,
    ]));
    if (ev.needs_captain) root.appendChild(h('p', { class: 'needcap', text: 'This game needs a Captain. The host stepped down. It stays on the calendar, and your spot is kept.' }));
    // map pin card
    const mapHref = ev.lat != null ? `https://www.google.com/maps/search/?api=1&query=${ev.lat},${ev.lng}` : null;
    root.appendChild(h('div', { class: 'gcard gmap' }, [
      h('span', { class: 'gpin' }, [icon('mappin', 24)]),
      h('div', { class: 'gmapt' }, [h('b', { text: ev.location_name }), ev.captain ? h('span', { text: 'Captain: ' + ev.captain }) : null, ev.notes ? h('span', { class: 'gnotes', text: ev.notes }) : null]),
      mapHref ? h('a', { class: 'goldlink', href: mapHref, target: '_blank', rel: 'noopener', text: 'Open map' }) : null,
    ]));
    // headcount card
    const left = spotsLeft(ev), pct = ev.capacity ? Math.min(100, Math.round(100 * ev.going / ev.capacity)) : (ev.going ? 100 : 0);
    const spotsTxt = left === null ? 'Open to all' : left > 0 ? left + (left === 1 ? ' spot left' : ' spots left') : (subsLeft(ev) ? 'Full · ' + subsLeft(ev) + ' sub ' + (subsLeft(ev) === 1 ? 'spot' : 'spots') + ' open' : 'Full · waitlist open');
    const faces = (ev.people || []).slice(0, 6).map(pp => h('span', { class: 'gface', title: pp.name, text: initials(pp.name) }));
    root.appendChild(h('div', { class: 'gcard ghead2' }, [
      h('div', { class: 'gcount-row' }, [
        h('div', {}, [h('div', { class: 'gbig', text: past ? (ev.attended || ev.going || 0) + ' PLAYED' : ev.going + ' RESERVED' }), past ? null : h('div', { class: 'gspots', text: spotsTxt })]),
        reserved && !past ? h('span', { class: 'youchip', text: ev.my_role === 'sub' ? 'You · Sub' : ev.my_role === 'wait' ? 'You · Waitlist' : 'You' }) : null,
      ]),
      past ? null : h('div', { class: 'gbar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(ev.capacity || ev.going || 1), 'aria-valuenow': String(ev.going), 'aria-label': 'Spots filled' }, [h('i', { style: 'width:' + pct + '%' })]),
      faces.length ? h('div', { class: 'gfaces' }, faces) : null,
    ]));
    if (past && ev.joined && !ev.hosted) root.appendChild(rateCard(ev));
    root.appendChild(chatCard(ev, past));
    if (!past) {
      const lbl = reserveLabel(ev);
      root.appendChild(h('div', { class: 'gbar2' }, [h('button', { type: 'button', class: 'reservebtn' + (ev.me ? ' outline' : ''), disabled: ev.busy, text: lbl, onclick: () => setReservation(ev, !ev.me) })]));
    }
  }
  function rateCard(ev) {
    const note = h('div', { class: 'gnotes', text: ev.myStars ? 'You rated this ' + ev.myStars + ' of 5.' : 'How was it?' });
    const row = h('div', { class: 'gstars', role: 'group', 'aria-label': 'Rate this game' });
    const paint = () => [...row.children].forEach((b, i) => { b.textContent = i < (ev.myStars || 0) ? '★' : '☆'; b.setAttribute('aria-pressed', String(i + 1 === ev.myStars)); });
    for (let n = 1; n <= 5; n++) row.appendChild(h('button', { type: 'button', class: 'gstar', 'aria-label': n + (n === 1 ? ' star' : ' stars'), onclick: async () => {
      const r = await call('POST', A + 'rate', { id: ev.id, stars: n });
      if (r.ok) { ev.myStars = n; note.textContent = 'You rated this ' + n + ' of 5.'; paint(); } else note.textContent = r.body.message || 'Could not save your rating.';
    } }));
    paint();
    return h('div', { class: 'gcard' }, [h('div', { class: 'gcardh', text: 'RATE IT' }), note, row]);
  }
  function lockedComposer(reason, ev) {
    const text = reason === 'readonly' ? 'Chat is closed' : 'Reserve to post';
    return h('button', { type: 'button', class: 'composer-locked', 'aria-disabled': 'true', onclick: () => { if (reason === 'reserve' && ev && !ev.busy) setReservation(ev, true); } }, [h('span', { text })]);
  }
  function chatCard(ev, past) {
    const ps = previewState, meId = S.chat.me;
    const total = totalOf(ev.id);
    const head = h('div', { class: 'gcardrow' }, [
      h('div', { class: 'gcardh', text: 'GROUP CHAT' + (total ? ' · ' + total : '') }),
      h('button', { type: 'button', class: 'goldlink', text: 'Open', 'aria-label': 'Open the full group chat', onclick: () => openChat(ev.id, { push: true }) }),
    ]);
    const list = h('div', { class: 'pchat', 'aria-live': 'polite' });
    if (!ps.loaded) list.appendChild(h('p', { class: 'gnotes', text: 'Loading…' }));
    else if (!ps.msgs.length) list.appendChild(h('p', { class: 'gnotes', text: 'No messages yet.' }));
    else ps.msgs.slice(-3).forEach(m => list.appendChild(bubbleSmall(m, meId)));
    let foot;
    if (ps.loaded && ps.canPost) {
      const input = h('input', { type: 'text', class: 'pinput', maxlength: String(MAX_BODY), placeholder: 'Message the group', 'aria-label': 'Message the group', enterkeyhint: 'send' });
      const send = h('button', { type: 'submit', class: 'sendbtn', 'aria-label': 'Send', disabled: true }, [icon('send', 20)]);
      input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
      foot = h('form', { class: 'pcomposer', onsubmit: async e => {
        e.preventDefault(); const text = input.value.trim(); if (!text) return;
        send.disabled = true; input.disabled = true;
        const r = await postMessage(ev.id, text, null);
        input.disabled = false;
        if (r.ok) { ps.msgs.push(r.body.message); input.value = ''; paintGame(ev); }
        else { toast(r.body.message || 'Could not send.'); send.disabled = false; input.focus(); }
      } }, [input, send]);
    } else foot = lockedComposer(ps.loaded ? ps.reason : (ev.me ? null : 'reserve'), ev);
    return h('div', { class: 'gcard gchatcard' }, [head, list, foot]);
  }
  function afterReservationChange(ev) {
    // A reservation change flips posting rights. Re-ask the server (also covers the Captain and admin cases).
    if (view.name === 'game' && view.id === Number(ev.id)) call('GET', A + 'chat-get&limit=3&id=' + ev.id).then(r => {
      if (r.ok && view.name === 'game' && view.id === Number(ev.id)) { previewState = { msgs: r.body.messages, canPost: r.body.canPost, reason: r.body.postReason, mode: r.body.mode, phase: r.body.phase, loaded: true, moderator: r.body.moderator }; paintGame(ev); }
    });
    if (chat && chat.id === Number(ev.id)) chatRefreshAccess();
  }
  async function postMessage(eventId, body, replyTo) {
    const r = await call('POST', A + 'chat-post', { id: eventId, body, replyTo });
    if (r.ok) { S.chat.counts[eventId] = (S.chat.counts[eventId] || 0) + 1; refreshUnread(); }
    return r;
  }

  // ---------- notification setting (bell) ----------
  const MODE_NAMES = { all: 'All messages', mentions: 'Mentions only', mute: 'Mute' };
  const modeName = m => MODE_NAMES[m] || MODE_NAMES.all;
  function sheet(title, kids, onClose) {
    closeSheet();
    const back = h('div', { class: 'sheetback', id: 'sheetBack', onclick: () => { closeSheet(); if (onClose) onClose(); } });
    const box = h('div', { class: 'sheet', id: 'sheetBox', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [h('div', { class: 'sheeth', text: title })].concat(kids));
    document.body.append(back, box);
    const first = box.querySelector('button'); if (first) first.focus();
    box.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); if (onClose) onClose(); } });
  }
  function closeSheet() { ['sheetBack', 'sheetBox'].forEach(i => { const n = $(i); if (n) n.remove(); }); }
  function modeSheet(eventId, current, done) {
    const opts = [['all', 'All messages', 'Email me about new messages (at most one email per 15 minutes).'], ['mentions', 'Mentions only', 'Only when someone @mentions or replies to me.'], ['mute', 'Mute', 'No badges, no emails for this game.']];
    sheet('Notifications for this game', opts.map(([k, label, sub]) => h('button', { type: 'button', class: 'sheetopt' + (k === current ? ' on' : ''), role: 'radio', 'aria-checked': String(k === current), onclick: async () => {
      closeSheet();
      const r = await call('PUT', A + 'chat-prefs', { id: eventId, mode: k });
      if (r.ok) { toast('Notifications: ' + modeName(k)); done(k); refreshUnread(); } else toast(r.body.message || 'Could not save.');
    } }, [h('b', { text: label }), h('span', { text: sub })])));
  }

  // ---------- Full chat screen ----------
  let chat = null;
  function mentionNodes(text, meName) {
    const out = [], re = /(@[\p{L}\p{N}][\p{L}\p{N}.]*(?: [\p{L}]\.)?)/gu;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
      out.push(h('span', { class: 'mention', text: m[0] }));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(document.createTextNode(text.slice(last)));
    return out;
  }
  function openChat(id, opts) {
    id = Number(id);
    if (opts && opts.push) { try { history.pushState({ chat: id }, '', '#g-' + id + '-chat'); } catch (e) {} }
    closeChatUi();
    const g = gameFromAny(id), ev = g ? g.ev : (S.extra || {})[id];
    chat = { id, ev, msgs: [], seen: new Set(), lastId: 0, lastReadAt: null, canPost: false, reason: 'reserve', mode: 'all', moderator: false, replyTo: null, tick: 0, timer: null,
      dividerShown: false, pending: 0, hiddenAt: null, me: S.chat.me, unreadAtOpen: 0 };
    buildChatShell();
    loadChatFull(true);
  }
  function closeChatUi() {
    if (chat && chat.timer) clearInterval(chat.timer);
    const n = $('chatScreen'); if (n) n.remove();
    document.body.classList.remove('chatopen');
    closeSheet();
  }
  function closeChat() {
    if (history.state && history.state.chat) { history.back(); return; }
    const id = chat && chat.id; closeChatUi(); chat = null;
    try { history.replaceState(null, '', '#g-' + id); } catch (e) {}
    if (id && view.name === 'game') showGame(id); else renderList();
    refreshUnread();
  }
  function buildChatShell() {
    const ev = chat.ev || {};
    const scr = h('div', { class: 'chatscreen', id: 'chatScreen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Group chat' });
    const bell = h('button', { type: 'button', class: 'gicon', id: 'chatBell', hidden: true });
    chat.dom = {
      scr, bell,
      sub: h('div', { class: 'gpagesub', id: 'chatSub' }),
      pin: h('button', { type: 'button', class: 'pinbar', hidden: true }),
      list: h('div', { class: 'chatlist', id: 'chatList', tabindex: '-1' }),
      jump: h('button', { type: 'button', class: 'jumpnew', hidden: true }),
      reply: h('div', { class: 'replybar', hidden: true }),
      quick: h('div', { class: 'quick' }),
      foot: h('div', { class: 'chatcomp' }),
    };
    const D = chat.dom;
    D.jump.addEventListener('click', () => { D.list.scrollTop = D.list.scrollHeight; D.jump.hidden = true; markReadSoon(); });
    scr.append(
      h('div', { class: 'ghdr chathdr' }, [
        h('button', { type: 'button', class: 'gicon', 'aria-label': 'Back', onclick: closeChat }, [icon('back', 22)]),
        h('div', { class: 'ghdrt' }, [h('h1', { class: 'gpagetitle', text: ev.sport || 'Group chat' }), D.sub]),
        bell,
      ]),
      D.pin, D.list, D.jump, D.reply, D.quick, D.foot);
    document.body.appendChild(scr); document.body.classList.add('chatopen');
    paintChatSub();
    D.list.appendChild(h('p', { class: 'gnotes cpad', text: 'Loading…' }));
  }
  function paintChatSub() {
    if (!chat) return;
    const ev = chat.ev || {};
    chat.dom.sub.textContent = ev.starts_at ? `${whenLine(ev.starts_at)} · ${ev.going || 0} in` : '';
  }
  async function loadChatFull(initial) {
    const c = chat; if (!c) return;
    const r = await call('GET', A + 'chat-get&id=' + c.id);
    if (!chat || chat !== c) return;
    if (!r.ok) { c.dom.list.textContent = ''; c.dom.list.appendChild(h('p', { class: 'gnotes cpad', text: r.body.message || 'Could not load the chat.' })); return; }
    const b = r.body;
    c.canPost = b.canPost; c.reason = b.postReason; c.mode = b.mode; c.moderator = b.moderator; c.me = b.me; c.pinned = b.pinned; c.lastReadAt = b.lastReadAt; c.phase = b.phase;
    if (b.game) { c.ev = c.ev || b.game; c.ev.going = b.game.going; c.ev.my_role = b.game.my_role; if (c.ev.me === undefined) c.ev.me = Boolean(b.game.my_role); if (!c.ev.starts_at) c.ev.starts_at = b.game.starts_at; if (!c.ev.sport) c.ev.sport = b.game.sport; }
    if (initial) {
      c.msgs = []; c.seen = new Set(); c.dom.list.textContent = '';
      b.messages.forEach(m => { c.msgs.push(m); c.seen.add(m.id); if (m.id > c.lastId) c.lastId = m.id; });
      renderAllMessages();
      paintChatChrome();
      // Scroll to the "N NEW" divider if there is one (otherwise the newest message), then mark read.
      const div = c.dom.list.querySelector('.newdiv');
      if (div) c.dom.list.scrollTop = Math.max(0, div.offsetTop - 60); else c.dom.list.scrollTop = c.dom.list.scrollHeight;
      markRead();
      startChatPolling();
    } else syncFull(b);
  }
  function paintChatChrome() {
    const c = chat, D = c.dom;
    paintChatSub();
    D.bell.hidden = !(c.ev && c.ev.me);
    D.bell.textContent = ''; D.bell.appendChild(icon('bell', 22));
    if (c.mode !== 'all') D.bell.appendChild(h('i', { class: 'gdot', text: c.mode === 'mute' ? '–' : '@' }));
    D.bell.setAttribute('aria-label', 'Chat notifications: ' + modeName(c.mode));
    D.bell.onclick = () => modeSheet(c.id, c.mode, m => { c.mode = m; paintChatChrome(); });
    paintPinned();
    paintFooter();
  }
  function paintPinned() {
    const c = chat, D = c.dom, p = c.pinned;
    D.pin.hidden = !p; D.pin.textContent = '';
    if (!p) return;
    D.pin.append(icon('pin', 16), h('span', { class: 'pintext', text: p.body }));
    D.pin.setAttribute('aria-label', 'Pinned message from ' + p.author + ': ' + p.body);
    D.pin.onclick = () => { const n = D.list.querySelector('[data-mid="' + p.id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); };
  }
  function paintFooter() {
    const c = chat, D = c.dom;
    D.foot.textContent = ''; D.quick.textContent = '';
    D.quick.hidden = !c.canPost;
    if (!c.canPost) { D.reply.hidden = true; D.foot.appendChild(lockedComposer(c.reason, c.ev)); return; }
    QUICK.forEach(q => D.quick.appendChild(h('button', { type: 'button', class: 'qchip', text: q, onclick: () => { const t = D.input; t.value = t.value ? t.value.replace(/\s*$/, ' ') + q : q; t.dispatchEvent(new Event('input')); t.focus(); } })));
    const input = h('textarea', { class: 'cinput', rows: '1', maxlength: String(MAX_BODY), placeholder: 'Message the group', 'aria-label': 'Message the group', enterkeyhint: 'send' });
    const send = h('button', { type: 'submit', class: 'sendbtn', 'aria-label': 'Send', disabled: true }, [icon('send', 20)]);
    D.input = input; D.send = send;
    input.addEventListener('input', () => { send.disabled = !input.value.trim(); input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!send.disabled) form.requestSubmit(); } });
    const form = h('form', { class: 'composer', onsubmit: e => { e.preventDefault(); sendFromComposer(); } }, [input, send]);
    D.foot.appendChild(form);
    paintReplyBar();
  }
  async function chatRefreshAccess() {
    const c = chat; if (!c) return;
    const r = await call('GET', A + 'chat-get&limit=1&id=' + c.id);
    if (!chat || chat !== c || !r.ok) return;
    c.canPost = r.body.canPost; c.reason = r.body.postReason; c.mode = r.body.mode;
    if (c.ev && r.body.game) { c.ev.going = r.body.game.going; c.ev.my_role = r.body.game.my_role; c.ev.me = Boolean(r.body.game.my_role); }
    c.lastReadAt = c.lastReadAt || r.body.lastReadAt;
    paintChatChrome();
  }

  // --- rendering messages ---
  function renderAllMessages() {
    const c = chat, list = c.dom.list; list.textContent = '';
    c.lastDay = ''; c.lastAuthor = null; c.dividerShown = false;
    const unread = c.msgs.filter(m => isUnread(m));
    c.unreadAtOpen = unread.length;
    if (!c.msgs.length) list.appendChild(h('p', { class: 'gnotes cpad empty', text: c.canPost === false && c.reason === 'reserve' ? 'No messages yet.' : 'No messages yet. Say something.' }));
    c.msgs.forEach(m => appendMessageNode(m, true));
  }
  function isUnread(m) {
    const c = chat; if (!c.lastReadAt || m.kind === 'system') return false;
    return Number(m.authorId) !== Number(c.me) && new Date(m.createdAt).getTime() > new Date(c.lastReadAt).getTime();
  }
  function appendMessageNode(m, initial) {
    const c = chat, list = c.dom.list;
    const empty = list.querySelector('.empty'); if (empty) empty.remove();
    const k = dayKey(m.createdAt);
    if (k !== c.lastDay) {
      c.lastDay = k; c.lastAuthor = null;
      const today = dayKey(new Date());
      list.appendChild(h('div', { class: 'datepill' }, [h('span', { text: k === today ? 'Today' : k === addDays(today, -1) ? 'Yesterday' : dayLabel(k) })]));
    }
    if (initial && !c.dividerShown && isUnread(m)) {
      c.dividerShown = true;
      list.appendChild(h('div', { class: 'newdiv', role: 'separator', 'aria-label': c.unreadAtOpen + ' new messages' }, [h('i'), h('span', { text: c.unreadAtOpen + ' NEW' }), h('i')]));
    }
    list.appendChild(messageNode(m));
  }
  function messageNode(m) {
    const c = chat;
    if (m.kind === 'system') { c.lastAuthor = null; return h('div', { class: 'sysline', 'data-mid': m.id, text: m.body }); }
    const mine = Number(m.authorId) === Number(c.me);
    const first = c.lastAuthor !== m.authorId; c.lastAuthor = m.authorId;
    const bub = h('div', { class: 'bub' }, []);
    if (m.replyToId && m.replyAuthor) {
      const toMe = Number(m.replyAuthorId) === Number(c.me);
      bub.appendChild(h('div', { class: 'rq' }, [
        toMe && !mine ? h('span', { class: 'rtome', text: 'Replying to you' }) : h('b', { text: 'Replying to ' + (Number(m.replyAuthorId) === Number(m.authorId) ? 'self' : m.replyAuthor) }),
        h('span', { class: 'rqt', text: m.replyBody || '' })]));
    }
    const body = h('div', { class: 'btxt' }); mentionNodes(m.body).forEach(n => body.appendChild(n)); bub.appendChild(body);
    bub.appendChild(h('time', { class: 'btime', datetime: m.createdAt, text: clock(m.createdAt) }));
    const row = h('div', { class: 'brow' + (mine ? ' mine' : ''), 'data-mid': m.id, tabindex: '0', role: 'group', 'aria-label': (mine ? 'You' : m.author) + ': ' + m.body }, []);
    if (!mine) row.appendChild(h('span', { class: 'bav' + (m.captain ? ' cap' : ''), 'aria-hidden': 'true', text: initials(m.author) }));
    const col = h('div', { class: 'bcol' });
    if (!mine && first) col.appendChild(h('div', { class: 'bname' }, [h('span', { text: m.author }), m.captain ? h('b', { class: 'captag', text: 'Captain' }) : null]));
    col.appendChild(bub); row.appendChild(col);
    if (m.pinned) bub.classList.add('pinned');
    wireGestures(row, m);
    if (m.tmp) row.classList.add('sending');
    return row;
  }
  // long-press or right-click opens the message menu; swipe right (or the menu) replies
  function wireGestures(row, m) {
    let timer = null, sx = 0, sy = 0, dx = 0, active = false;
    const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
    row.addEventListener('pointerdown', e => {
      if (e.button) return; sx = e.clientX; sy = e.clientY; dx = 0; active = true;
      timer = setTimeout(() => { timer = null; active = false; row.style.transform = ''; messageMenu(m); }, 500);
    });
    row.addEventListener('pointermove', e => {
      if (!active) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (Math.abs(my) > 12 || Math.abs(mx) > 12) clear();
      if (Math.abs(my) < 24 && mx > 0) { dx = Math.min(mx, 90); row.style.transform = 'translateX(' + dx + 'px)'; }
    });
    const end = () => { clear(); if (active && dx > 60) setReply(m); active = false; dx = 0; row.style.transform = ''; };
    row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end); row.addEventListener('pointerleave', () => { if (active) end(); });
    row.addEventListener('contextmenu', e => { e.preventDefault(); clear(); active = false; messageMenu(m); });
    row.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); messageMenu(m); } });
  }
  function messageMenu(m) {
    const c = chat; if (!c || m.tmp) return;
    const items = [];
    if (c.canPost) items.push(['Reply', () => setReply(m)]);
    if (c.moderator) {
      items.push([m.pinned || (c.pinned && c.pinned.id === m.id) ? 'Unpin' : 'Pin', async () => {
        const want = !(c.pinned && c.pinned.id === m.id);
        const r = await call('PATCH', A + 'chat-pin', { id: m.id, pinned: want });
        if (r.ok) { c.pinned = want ? m : null; c.msgs.forEach(x => { x.pinned = want && x.id === m.id; }); paintPinned(); toast(want ? 'Pinned.' : 'Unpinned.'); } else toast(r.body.message || 'Could not save.');
      }]);
      items.push(['Delete message', async () => {
        const r = await call('DELETE', A + 'chat-delete&id=' + m.id);
        if (r.ok) { removeMessage(m.id); toast('Message deleted.'); } else toast(r.body.message || 'Could not delete.');
      }]);
    }
    if (!items.length) { toast('Reserve a spot to reply.'); return; }
    sheet(m.author + ': ' + (m.body.length > 40 ? m.body.slice(0, 40) + '…' : m.body), items.map(([label, run]) => h('button', { type: 'button', class: 'sheetopt', onclick: () => { closeSheet(); run(); } }, [h('b', { text: label })])));
  }
  function removeMessage(id) {
    const c = chat; if (!c) return;
    const n = c.dom.list.querySelector('[data-mid="' + id + '"]'); if (n) n.remove();
    c.msgs = c.msgs.filter(x => x.id !== id);
    if (c.pinned && c.pinned.id === id) { c.pinned = null; paintPinned(); }
  }
  function setReply(m) {
    if (!chat || !chat.canPost) return;
    chat.replyTo = m; paintReplyBar();
    if (chat.dom.input) chat.dom.input.focus();
  }
  function paintReplyBar() {
    const c = chat, D = c.dom, r = c.replyTo;
    D.reply.hidden = !r; D.reply.textContent = '';
    if (!r) return;
    D.reply.append(h('div', { class: 'replyt' }, [h('b', { text: 'Replying to ' + (Number(r.authorId) === Number(c.me) ? 'yourself' : r.author) }), h('span', { text: r.body })]),
      h('button', { type: 'button', class: 'gicon', 'aria-label': 'Cancel reply', onclick: () => { c.replyTo = null; paintReplyBar(); } }, [icon('close', 20)]));
  }

  // --- sending ---
  async function sendFromComposer() {
    const c = chat, D = c.dom, text = D.input.value.trim(); if (!text) return;
    const reply = c.replyTo;
    const tmp = { id: 'tmp' + Date.now(), tmp: true, kind: 'user', authorId: c.me, author: 'You', body: text, replyToId: reply ? reply.id : null, replyAuthor: reply ? reply.author : null, replyAuthorId: reply ? reply.authorId : null, replyBody: reply ? reply.body.slice(0, 120) : null, createdAt: new Date().toISOString(), captain: false };
    D.input.value = ''; D.input.style.height = 'auto'; D.send.disabled = true; c.replyTo = null; paintReplyBar();
    appendMessageNode(tmp, false);
    const sendingNode = c.dom.list.lastElementChild;
    c.dom.list.scrollTop = c.dom.list.scrollHeight;
    const r = await postMessage(c.id, text, reply ? reply.id : null);
    if (!chat || chat !== c) return;
    if (r.ok) {
      const m = r.body.message;
      if (c.seen.has(m.id)) { sendingNode.remove(); }
      else { c.seen.add(m.id); c.msgs.push(m); if (m.id > c.lastId) c.lastId = m.id; const real = messageNode(m); sendingNode.replaceWith(real); }
      c.dom.list.scrollTop = c.dom.list.scrollHeight;
      markRead();
    } else {
      sendingNode.remove();
      D.input.value = text; D.send.disabled = false; c.replyTo = reply; paintReplyBar();
      toast(r.body.message || 'Could not send.');
      if (r.body.reason === 'reserve' || r.body.reason === 'readonly') chatRefreshAccess();
    }
  }

  // --- reading and polling ---
  let readTimer = null;
  function markReadSoon() { clearTimeout(readTimer); readTimer = setTimeout(markRead, 600); }
  async function markRead() {
    const c = chat; if (!c) return;
    if (!(c.ev && c.ev.me)) return;               // no spot, no unread tracking
    bumpLocalRead(c.id);
    const r = await call('POST', A + 'chat-read', { id: c.id });
    if (r.ok) { c.lastReadAt = new Date().toISOString(); refreshUnread(); }
  }
  function startChatPolling() {
    const c = chat; if (!c) return;
    if (c.timer) clearInterval(c.timer); c.timer = null;
    if (document.visibilityState === 'visible') c.timer = setInterval(pollChat, CHAT_POLL_MS);
  }
  function chatVisibilityChanged(visible) {
    if (!chat) return;
    if (visible) { pollChat(true); startChatPolling(); } else if (chat.timer) { clearInterval(chat.timer); chat.timer = null; }
  }
  const nearBottom = l => l.scrollHeight - l.scrollTop - l.clientHeight < 80;
  async function pollChat(forceFull) {
    const c = chat; if (!c || document.visibilityState !== 'visible') return;
    c.tick++;
    if (forceFull === true || c.tick % FULL_SYNC_EVERY === 0) { loadChatFull(false); return; }
    const r = await call('GET', A + 'chat-get&id=' + c.id + '&since=' + c.lastId);
    if (!chat || chat !== c || !r.ok || r.status === 204 || !r.body) return;
    appendIncoming(r.body.messages, r.body);
  }
  function appendIncoming(msgs, meta) {
    const c = chat, list = c.dom.list;
    const fresh = msgs.filter(m => !c.seen.has(m.id));
    if (meta) { c.canPost = meta.canPost; }
    if (!fresh.length) return;
    const stick = nearBottom(list);
    let fromOthers = 0;
    fresh.forEach(m => {
      c.seen.add(m.id); c.msgs.push(m); if (m.id > c.lastId) c.lastId = m.id;
      appendMessageNode(m, false);
      if (m.kind === 'user' && Number(m.authorId) !== Number(c.me)) fromOthers++;
      if (m.kind === 'system' && c.ev) { const mm = /(\d+) in/.exec(m.body); if (mm) { c.ev.going = Number(mm[1]); paintChatSub(); } }
    });
    if (stick) { list.scrollTop = list.scrollHeight; if (fromOthers) markReadSoon(); }
    else if (fromOthers) { c.pending += fromOthers; c.dom.jump.hidden = false; c.dom.jump.textContent = '↓ ' + c.pending + ' new'; }
    list.addEventListener('scroll', function onS() { if (nearBottom(list)) { c.pending = 0; c.dom.jump.hidden = true; markReadSoon(); list.removeEventListener('scroll', onS); } });
  }
  // Full refresh: drop posts deleted by someone else, pick up pin changes, and append anything missed.
  function syncFull(b) {
    const c = chat, ids = new Set(b.messages.map(m => m.id));
    const min = b.messages.length ? b.messages[0].id : Infinity;
    c.msgs.filter(m => !m.tmp && m.id >= min && !ids.has(m.id)).forEach(m => removeMessage(m.id));
    c.pinned = b.pinned; paintPinned();
    c.canPost = b.canPost; c.reason = b.postReason; c.moderator = b.moderator; c.mode = b.mode;
    if (b.game && c.ev) { c.ev.going = b.game.going; c.ev.my_role = b.game.my_role; c.ev.me = Boolean(b.game.my_role); paintChatSub(); }
    appendIncoming(b.messages, null);
    paintChatChrome();
  }

  // ---------- entry points for portal.html ----------
  function route() {
    const hash = location.hash; let m;
    if ((m = /^#g-(\d+)-chat$/.exec(hash))) {
      const id = Number(m[1]);
      P.showTab('games', true, true);
      if (!(view.name === 'game' && view.id === id)) showGame(id);
      if (!chat || chat.id !== id) openChat(id, { push: false });
      return true;
    }
    if (chat) { closeChatUi(); chat = null; refreshUnread(); }
    if ((m = /^#(?:g|ev)-(\d+)$/.exec(hash))) { P.showTab('games', true, true); showGame(Number(m[1])); return true; }
    if (hash === '#games') { P.showTab('games', true, true); renderList(); return true; }
    return false;
  }
  function start(portal) {
    P = window.MacPortal; S = portal.state;
    S.chat = S.chat || { counts: {}, unread: { total: 0, perGame: {} }, me: null };
    paintBadges(); startUnreadPolling();
  }
  // Called when the Games tab is shown from the nav: back to the list.
  function showTabGames() { if (chat) { closeChatUi(); chat = null; } renderList(); refreshUnread(); }
  // Another tab was opened: take the chat screen down.
  function leave() { if (chat) { closeChatUi(); chat = null; } view = { name: 'list', id: null }; }

  window.MacGames = { start, route, renderList, showTabGames, leave, open, refreshUnread, paintBadges, badgeText, weekendLabel, weekendOf };
})();
