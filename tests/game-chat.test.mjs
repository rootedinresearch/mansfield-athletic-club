import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_BODY, RATE_LIMIT_PER_MINUTE, CHAT_READONLY_AFTER_DAYS, cleanBody, validateBody, escapeHtml, chatPhase, canRead, postAccess, canModerate,
  overRateLimit, rateLimitedByTimes, mentionsMember, countUnread, parseSince, badgeText, systemLine, presentMessage, immediateReason,
} from '../lib/chat-core.mjs';

const T = m => new Date(Date.UTC(2026, 11, 6, 12, m)).toISOString();
const me = { member_id: 1, account_id: 10, full_name: 'Kevin Smith', is_admin: false };
const msg = (o = {}) => ({ event_id: 5, author_id: 2, kind: 'user', body: 'hi', created_at: T(30), deleted_at: null, reply_author_id: null, ...o });
const reserved = (o = {}) => ({ 5: { reserved: true, mode: 'all', lastReadAt: T(0), ...o } });

test('unread: all mode counts other people\'s posts after my last read', () => {
  const r = countUnread({ rows: [msg(), msg({ created_at: T(31) }), msg({ created_at: T(-5) })], games: reserved(), me });
  assert.deepEqual(r, { total: 2, perGame: { 5: 2 } });
});
test('unread: my own posts, deleted posts and system lines never count', () => {
  const rows = [msg({ author_id: 1 }), msg({ deleted_at: T(40) }), msg({ kind: 'system' }), msg()];
  assert.equal(countUnread({ rows, games: reserved(), me }).total, 1);
});
test('unread: mentions mode counts only @mentions and replies to me', () => {
  const rows = [msg(), msg({ body: 'see you @Kevin' }), msg({ body: 'ok', reply_author_id: 1 }), msg({ body: '@Kevin L. nope' })];
  assert.equal(countUnread({ rows, games: reserved({ mode: 'mentions' }), me }).total, 2);
  assert.equal(countUnread({ rows, games: reserved({ mode: 'all' }), me }).total, 4);
});
test('unread: mute is zero; unreserved is zero; no read marker counts everything', () => {
  const rows = [msg(), msg({ body: '@Kevin' })];
  assert.equal(countUnread({ rows, games: reserved({ mode: 'mute' }), me }).total, 0);
  assert.equal(countUnread({ rows, games: reserved({ reserved: false }), me }).total, 0);
  assert.equal(countUnread({ rows, games: {}, me }).total, 0);
  assert.equal(countUnread({ rows, games: reserved({ lastReadAt: null }), me }).total, 2);
});
test('unread: per game totals add up across games', () => {
  const games = { 5: { reserved: true, mode: 'all', lastReadAt: T(0) }, 6: { reserved: true, mode: 'all', lastReadAt: T(0) } };
  const r = countUnread({ rows: [msg(), msg({ event_id: 6 }), msg({ event_id: 6 })], games, me });
  assert.deepEqual(r, { total: 3, perGame: { 5: 1, 6: 2 } });
});

const ev = { id: 5, status: 'approved', starts_at: '2026-12-06T21:30:00Z', created_by_account_id: 99 };
const now = new Date('2026-12-06T12:00:00Z');
test('permissions: any paid member reads; no session does not', () => {
  assert.equal(canRead(me), true); assert.equal(canRead(null), false); assert.equal(canRead({}), false);
});
test('permissions: unreserved member cannot post; reserved, waitlisted and sub can', () => {
  assert.deepEqual(postAccess({ me, event: ev, rsvpRole: null, now }), { ok: false, reason: 'reserve' });
  for (const rsvpRole of ['player', 'wait', 'sub']) assert.equal(postAccess({ me, event: ev, rsvpRole, now }).ok, true);
});
test('permissions: the game\'s Captain and an admin post without a reservation; another Captain does not', () => {
  assert.equal(postAccess({ me: { ...me, account_id: 99 }, event: ev, now }).isCaptain, true);
  assert.equal(postAccess({ me: { ...me, is_admin: true }, event: ev, now }).isAdmin, true);
  assert.equal(postAccess({ me: { ...me, account_id: 98 }, event: ev, now }).ok, false);
});
test('permissions: cancelling keeps reading, removes posting; read-only 7 days after the game', () => {
  assert.equal(canRead(me), true);
  assert.equal(postAccess({ me, event: ev, rsvpRole: null, now }).ok, false);
  assert.equal(CHAT_READONLY_AFTER_DAYS, 7);
  assert.equal(chatPhase(ev.starts_at, new Date('2026-12-13T21:29:00Z')), 'open');
  assert.equal(chatPhase(ev.starts_at, new Date('2026-12-13T21:31:00Z')), 'readonly');
  assert.deepEqual(postAccess({ me, event: ev, rsvpRole: 'player', now: new Date('2026-12-20T00:00:00Z') }), { ok: false, reason: 'readonly' });
  assert.equal(postAccess({ me: null, event: ev, now }).reason, 'login');
  assert.equal(postAccess({ me, event: { ...ev, status: 'pending' }, rsvpRole: 'player', now }).reason, 'unavailable');
});
test('permissions: only admin or that game\'s Captain moderate', () => {
  assert.equal(canModerate({ me: { ...me, is_admin: true }, event: ev }), true);
  assert.equal(canModerate({ me: { ...me, account_id: 99 }, event: ev }), true);
  assert.equal(canModerate({ me, event: ev }), false);
});

test('rate limit: 10 a minute per member', () => {
  assert.equal(RATE_LIMIT_PER_MINUTE, 10);
  assert.equal(overRateLimit(9), false); assert.equal(overRateLimit(10), true);
  const at = new Date('2026-12-06T12:00:30Z');
  const ten = Array.from({ length: 10 }, (_, i) => new Date(at.getTime() - i * 1000));
  assert.equal(rateLimitedByTimes(ten, at), true);
  assert.equal(rateLimitedByTimes(ten.slice(1), at), false);
  assert.equal(rateLimitedByTimes([...ten.slice(0, 9), new Date(at.getTime() - 61000)], at), false);
});

test('body: trimmed, controls dropped, empty rejected, 1000 max, never stored escaped', () => {
  assert.equal(cleanBody('  hi \u0000there  \r\n\r\n\r\n\r\nok '), 'hi there\n\nok');
  assert.equal(validateBody('   ').ok, false);
  assert.equal(validateBody('a'.repeat(MAX_BODY)).ok, true);
  assert.equal(validateBody('a'.repeat(MAX_BODY + 1)).ok, false);
  assert.equal(validateBody('<b>x</b>').body, '<b>x</b>');
  assert.equal(escapeHtml('<b>"x"&\'</b>'), '&lt;b&gt;&quot;x&quot;&amp;&#39;&lt;/b&gt;');
});

test('mentions: first name, optional last initial, whole word', () => {
  assert.equal(mentionsMember('hey @kevin', 'Kevin Smith'), true);
  assert.equal(mentionsMember('hey @Kevin S. go', 'Kevin Smith'), true);
  assert.equal(mentionsMember('hey @Kevin L. go', 'Kevin Smith'), false);
  assert.equal(mentionsMember('hey @Kevins', 'Kevin Smith'), false);
  assert.equal(mentionsMember('kevin@x.com', 'Kevin Smith'), false);
});

test('helpers: since, badge cap, system lines, presentMessage hides deleted text', () => {
  assert.deepEqual(parseSince('42'), { id: 42 }); assert.equal(parseSince(''), null); assert.equal(parseSince('nope'), null);
  assert.ok(parseSince('2026-12-06T12:00:00Z').at);
  assert.equal(badgeText(0), '0'); assert.equal(badgeText(9), '9'); assert.equal(badgeText(10), '9+');
  assert.equal(systemLine({ name: 'Kevin Smith', action: 'reserve', going: 9, capacity: 10 }), 'Kevin S. reserved a spot · 9 in, 1 spot left');
  assert.equal(systemLine({ name: 'Kevin Smith', action: 'cancel', going: 8, capacity: 10 }), 'Kevin S. cancelled · 8 in, 2 spots left');
  const p = presentMessage({ id: 1, event_id: 5, author_id: 2, author_name: 'Dan Roe', body: 'secret', deleted_at: T(1), created_at: T(0) }, { captainMemberId: 2 });
  assert.equal(p.body, ''); assert.equal(p.deleted, true); assert.equal(p.captain, true); assert.equal(p.author, 'Dan R.');
});

test('email rules: mention and reply notify, staff posts notify "all" only, never the author, never muted', () => {
  const to = { member_id: 1, full_name: 'Kevin Smith', mode: 'all' };
  const base = { msg: { body: 'plain', reply_author_id: null }, to, authorId: 2, authorIsStaff: false };
  assert.equal(immediateReason(base), null);
  assert.equal(immediateReason({ ...base, msg: { body: '@Kevin' } }), 'mention');
  assert.equal(immediateReason({ ...base, msg: { body: 'x', reply_author_id: 1 } }), 'reply');
  assert.equal(immediateReason({ ...base, authorIsStaff: true }), 'staff');
  assert.equal(immediateReason({ ...base, authorIsStaff: true, to: { ...to, mode: 'mentions' } }), null);
  assert.equal(immediateReason({ ...base, msg: { body: '@Kevin' }, to: { ...to, mode: 'mute' } }), null);
  assert.equal(immediateReason({ ...base, msg: { body: '@Kevin' }, authorId: 1 }), null);
});

// ---- wiring: routes, migration, client, redirects ----
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('wiring: chat routes live in events-api; admin routes in admin-api', () => {
  const api = read('lib/events-api.mjs');
  for (const r of ['chat-get', 'chat-post', 'chat-read', 'chat-unread', 'chat-prefs', 'chat-delete', 'chat-pin']) assert.ok(api.includes(`'${r}'`), r);
  const adm = read('lib/admin-api.mjs');
  for (const r of ['admin-chat-messages', 'admin-chat-delete', 'admin-chat-pin']) assert.ok(adm.includes(`'${r}'`), r);
});
test('wiring: migration creates the three tables and the (event_id, created_at) index', () => {
  const m = read('scripts/setup-services.mjs');
  for (const t of ['game_messages', 'game_chat_reads', 'game_chat_prefs']) assert.match(m, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}`));
  assert.match(m, /game_messages_event_created[\s\S]{0,80}\(event_id, created_at\)/);
  assert.match(m, /mode IN \('all', ?'mentions', ?'mute'\)/);
});
test('wiring: portal nav, badges, games client; /events redirects to /games', () => {
  const p = read('portal.html');
  assert.ok(p.includes('id="badgeGames"') && p.includes('id="badgeSchedule"') && p.includes('assets/games.js'));
  const v = JSON.parse(read('vercel.json'));
  assert.ok(v.redirects.some(r => r.source === '/events' && r.destination === '/games'));
  assert.ok(v.rewrites.some(r => r.source === '/games'));
  const g = read('assets/games.js');
  for (const s of ['Reserve to post', 'Cancel reservation', 'Join waitlist', 'Reservation cancelled', 'Replying to you', 'NEW']) assert.ok(g.includes(s), s);
  assert.ok(!/\bultimate\b(?! frisbee)/i.test(g.replace(/ultimate frisbee/gi, '')), 'say ultimate frisbee');
});
