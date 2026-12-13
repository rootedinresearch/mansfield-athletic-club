import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent, rsvpToken, verifyRsvpToken, digestAppliesToday, validPref, SPORTS, formatWhen, mapsLink } from '../lib/events-core.mjs';
import { eventsEmail, ownerReviewEmail } from '../lib/event-email.mjs';

const now = new Date('2026-12-01T15:00:00Z');
const good = { sport: '3v3 basketball', startsAt: '2026-12-05T15:00:00Z', locationName: 'Katherine Rose Park', lat: 32.56, lng: -97.14, notes: 'Wear red' };

test('event validation accepts a good event and rejects bad input', () => {
  assert.equal(validateEvent(good, now).ok, true);
  const bad = o => validateEvent({ ...good, ...o }, now);
  assert.equal(bad({ sport: 'Curling' }).ok, false);
  assert.equal(bad({ startsAt: 'nope' }).ok, false);
  assert.equal(bad({ startsAt: '2026-12-01T15:05:00Z' }).ok, false);
  assert.equal(bad({ startsAt: '2026-12-01T14:00:00Z' }).ok, false); // an hour ago
  assert.equal(bad({ startsAt: '2027-12-01T15:00:00Z' }).ok, false);
  assert.equal(bad({ locationName: ' ' }).ok, false);
  assert.equal(bad({ lat: 91 }).ok, false);
  assert.equal(bad({ lat: undefined, lng: undefined }).ok, false);
  assert.equal(bad({ notes: 'x'.repeat(501) }).ok, false);
  assert.ok(SPORTS.includes('Other'));
});

test('RSVP tokens bind to event and member and reject tampering', () => {
  const env = { DATABASE_URL: 'postgres://secret' };
  const t = rsvpToken(env, 7, 42);
  assert.equal(verifyRsvpToken(env, 7, 42, t), true);
  assert.equal(verifyRsvpToken(env, 8, 42, t), false);
  assert.equal(verifyRsvpToken(env, 7, 43, t), false);
  assert.equal(verifyRsvpToken(env, 7, 42, t + 'x'), false);
  assert.equal(verifyRsvpToken({ DATABASE_URL: 'other' }, 7, 42, t), false);
  assert.equal(verifyRsvpToken({}, 7, 42, t), false);
});

test('digest schedule: daily and real-time catch-up every run, weekly only on Mondays (Chicago)', () => {
  const mon = new Date('2026-12-07T15:00:00Z'), tue = new Date('2026-12-01T15:00:00Z');
  assert.equal(digestAppliesToday('daily', tue), true);
  assert.equal(digestAppliesToday('realtime', tue), true);
  assert.equal(digestAppliesToday('weekly', tue), false);
  assert.equal(digestAppliesToday('weekly', mon), true);
  assert.equal(validPref('daily'), true);
  assert.equal(validPref('hourly'), false);
});

test('member email includes details and a one-tap Reserve link to the game, and escapes content', () => {
  const env = { DATABASE_URL: 'postgres://secret', SITE_URL: 'https://club.test' };
  const ev = { id: 7, sport: 'Soccer', starts_at: '2026-12-05T20:00:00Z', location_name: 'Park <script>', lat: 1.5, lng: 2.5, notes: 'Red shirt' };
  const m = eventsEmail({ events: [ev], member: { id: 42, full_name: 'Greg H' }, env, kind: 'realtime' });
  assert.match(m.subject, /^New pickup: Soccer/);
  assert.ok(m.text.includes('Reserve: https://club.test/games#g-7'));
  assert.ok(!m.text.includes('/rsvp') && !/I'm in/.test(m.html), 'no RSVP confirmation page and no I\'m in button');
  assert.ok(m.text.includes(mapsLink(1.5, 2.5)));
  assert.ok(!m.html.includes('<script>'));
  const d = eventsEmail({ events: [ev, { ...ev, id: 8 }], member: { id: 42, full_name: 'Greg' }, env, kind: 'digest' });
  assert.match(d.subject, /Upcoming pickups \(2\)/);
  assert.ok(formatWhen(ev.starts_at).includes('December'));
});

test('owner review email carries the review link', () => {
  const m = ownerReviewEmail({ ev: { ...good }, captainName: 'Cap', link: 'https://club.test/review?token=abc' });
  assert.ok(m.text.includes('https://club.test/review?token=abc'));
});

import { createEvent, MAX_PENDING_EVENTS, MAX_EVENTS_PER_DAY } from '../lib/events-store.mjs';

test('createEvent enforces per-Captain pending and daily limits in the INSERT itself', async () => {
  let q = '', vals = [];
  const sql = async (strings, ...v) => { q = strings.join('?'); vals = v; return []; };
  const r = await createEvent(sql, 7, { sport: 'Softball', startsAt: new Date().toISOString(), locationName: 'Park', lat: 1, lng: 2, notes: '' }, false);
  assert.equal(r, null, 'blocked insert returns null');
  assert.match(q, /status = 'pending'\) < \?/);
  assert.match(q, /24 hours/);
  assert.match(q, /NOT EXISTS/, 'duplicate submissions are rejected');
  assert.match(q, /status = 'pending'\) < \?/);
  assert.ok(vals.includes(MAX_PENDING_EVENTS) && vals.includes(MAX_EVENTS_PER_DAY));
});

import { notifyRealtime } from '../lib/events-store.mjs';
test('Real-time notify for a specific approved event is not limited by the 14-day digest window', async () => {
  let q = '';
  const sql = async (strings) => { q += strings.join('?'); return []; };
  await notifyRealtime(sql, 5, {});
  // A specific event is notified even right as it starts (Start now); only the digest sweep is limited to the next 14 days.
  assert.match(q, /e\.id = \?::bigint AND e\.starts_at > now\(\) - interval '3 hours'/);
  assert.match(q, /\?::bigint IS NULL AND e\.starts_at > now\(\) AND e\.starts_at < now\(\) \+ interval '14 days'/);
});

test('createEvent takes an advisory lock in the same transaction as the capped insert', async () => {
  const seen = [];
  const sql = async (strings) => strings.join('?');
  sql.transaction = async queries => { seen.push(...(await Promise.all(queries))); return [[], [{ id: 1, status: 'pending' }]]; };
  const r = await createEvent(sql, 7, { sport: 'Softball', startsAt: new Date().toISOString(), locationName: 'Park', lat: 1, lng: 2, notes: '' }, false);
  assert.match(seen[0], /pg_advisory_xact_lock/);
  assert.match(seen[1], /INSERT INTO events/);
  assert.equal(r.id, 1);
});

test('events API module parses and exposes its handlers', async () => {
  const m = await import('../lib/events-api.mjs');
  assert.equal(typeof m.handle, 'function');
  assert.equal(typeof m.cron, 'function');
});

import { validStartClock } from '../lib/events-core.mjs';
test('start times: 15-minute steps, 5:00 AM through 11:00 PM Chicago time', () => {
  const at = (h, m) => new Date(`2026-12-05T${String(h + 6).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`); // CST = UTC-6
  assert.equal(validStartClock(at(5, 0)), true);
  assert.equal(validStartClock(at(4, 45)), false, 'before 5 AM');
  assert.equal(validStartClock(at(9, 30)), true);
  assert.equal(validStartClock(at(9, 10)), false, 'not a 15-minute step');
  assert.equal(validStartClock(new Date('2026-12-06T05:00:00Z')), true, '11:00 PM CST');
  assert.equal(validStartClock(new Date('2026-12-06T05:15:00Z')), false, 'after 11:00 PM');
});

test('spot limit: blank means no limit, whole numbers 2 to 200 only', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const good = { sport: 'Ultimate frisbee', startsAt: '2026-12-06T21:00:00Z', locationName: 'Park', lat: 32.5, lng: -97.1 };
  assert.equal(validateEvent(good, now).value.capacity, null);
  assert.equal(validateEvent({ ...good, capacity: '' }, now).value.capacity, null);
  assert.equal(validateEvent({ ...good, capacity: '16' }, now).value.capacity, 16);
  for (const bad of ['1', '201', '2.5', 'abc', '-4']) assert.equal(validateEvent({ ...good, capacity: bad }, now).ok, false, bad);
});

import { settleRoles } from '../lib/events-core.mjs';
test('settleRoles fills players, then subs, then waitlist, and promotes on a cancel', () => {
  const rows = [{ id: 1, role: 'player' }, { id: 2, role: 'player' }, { id: 3, role: 'sub' }, { id: 4, role: 'wait' }, { id: 5, role: 'wait' }];
  assert.deepEqual(settleRoles(rows, 2, 1), []);
  // a player cancels: the sub moves up and the first waitlisted member becomes the sub
  assert.deepEqual(settleRoles(rows.filter(r => r.id !== 1), 2, 1), [[3, 'player'], [4, 'sub']]);
  assert.deepEqual(settleRoles([{ id: 1, role: 'player' }, { id: 2, role: 'player' }], 1, 0), [[2, 'wait']]);
  assert.deepEqual(settleRoles([{ id: 1, role: 'wait' }], null, null), [[1, 'player']]);
});
test('validateEvent checks sub spots', () => {
  assert.equal(validateEvent({ ...good, subSpots: '2' }, now).value.subSpots, 2);
  assert.equal(validateEvent(good, now).value.subSpots, null);
  assert.equal(validateEvent({ ...good, subSpots: '50' }, now).ok, false);
});
