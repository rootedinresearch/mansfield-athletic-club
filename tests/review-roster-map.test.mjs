import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { shortName, cleanComment, presentMemberEvent, MAX_COMMENT } from '../lib/events-core.mjs';
import { decisionEmail, eventsEmail } from '../lib/event-email.mjs';
import { decide, captainRoster, setCheckin, notifyDecision } from '../lib/events-store.mjs';

test('shortName gives first name + last initial and never leaks more', () => {
  assert.equal(shortName('Greg Hladik'), 'Greg H.');
  assert.equal(shortName('  mary  ann   van der berg '), 'mary B.');
  assert.equal(shortName('Prince'), 'Prince');
  assert.equal(shortName(''), 'Member');
  assert.equal(shortName(null), 'Member');
});

test('cleanComment trims and caps length', () => {
  assert.equal(cleanComment('  hi  '), 'hi');
  assert.equal(cleanComment(undefined), '');
  assert.equal(cleanComment('x'.repeat(MAX_COMMENT + 50)).length, MAX_COMMENT);
});

test('presentMemberEvent exposes short names only', () => {
  const out = presentMemberEvent({ id: 1, going: 2, captain_full_name: 'Cap Tain', attendee_names: ['Greg Hladik', 'Mike Smith'] });
  assert.deepEqual(out.attendees, ['Greg H.', 'Mike S.']);
  assert.equal(out.captain, 'Cap T.');
  assert.ok(!JSON.stringify(out).includes('Hladik'));
  assert.ok(!('captain_full_name' in out) && !('attendee_names' in out));
  assert.deepEqual(presentMemberEvent({ id: 2 }).attendees, []);
  const p = presentMemberEvent({ attendee_info: [{ n: 'Greg Hladik', s: 'abc', c: true, b: false }] }).people;
  assert.deepEqual(p, [{ name: 'Greg H.', slug: 'abc', captain: true, badass: false, role: 'player' }]);
  assert.ok(!JSON.stringify(p).includes('Hladik'));
});

const ev = { id: 9, sport: 'Soccer', starts_at: '2026-12-05T20:00:00Z', location_name: 'Park <b>', lat: 1, lng: 2 };

test('rejection email carries the reason and a link to the portal request, escaped', () => {
  const m = decisionEmail({ ev, first: 'Cap', decision: 'reject', comment: 'Move to a public park <script>', link: 'https://club.test/portal#ev-9' });
  assert.match(m.subject, /^Not approved yet: Soccer/);
  assert.ok(m.text.includes('Move to a public park <script>'));
  assert.ok(m.text.includes('https://club.test/portal#ev-9'));
  assert.ok(!m.html.includes('<script>'));
  assert.ok(m.html.includes('https://club.test/portal#ev-9'));
  assert.match(m.text, /submit it again/);
});

test('approval email includes the optional note and still links to the request', () => {
  const m = decisionEmail({ ev, first: 'Cap', decision: 'approve', comment: 'Bring cones', link: 'https://club.test/portal#ev-9' });
  assert.match(m.subject, /^Approved: Soccer/);
  assert.ok(m.text.includes('Bring cones') && m.text.includes('#ev-9'));
  const none = decisionEmail({ ev, first: 'Cap', decision: 'approve', comment: '', link: 'https://x/p' });
  assert.ok(!none.text.includes('Note from the club'));
});

test('member event emails name the Captain', () => {
  const env = { DATABASE_URL: 'x', SITE_URL: 'https://club.test' };
  const m = eventsEmail({ events: [{ ...ev, captain: 'Cap T.' }], member: { id: 1, full_name: 'A B' }, env, kind: 'realtime' });
  assert.ok(m.text.includes('Captain: Cap T.') && m.html.includes('Captain: Cap T.'));
});

test('decide stores the comment and decision time', async () => {
  let q, vals;
  const sql = async (s, ...v) => { q = s.join('?'); vals = v; return [{ id: 5 }]; };
  assert.equal(await decide(sql, 'tok'.repeat(10), 'reject', 'Too close to a school'), 5);
  assert.match(q, /owner_comment/);
  assert.match(q, /decided_at/);
  assert.ok(vals.includes('Too close to a school'));
  assert.ok(vals.includes('rejected'));
});

test('notifyDecision mails the Captain and tolerates send failure', async () => {
  const sql = async () => [{ id: 9, sport: 'Soccer', starts_at: ev.starts_at, location_name: 'P', full_name: 'Cap Tain', email: 'cap@example.com' }];
  // @example.com is never emailed by the mailer, so this exercises the build + guard path without sending.
  const r = await notifyDecision(sql, 9, 'reject', 'No', { SITE_URL: 'https://club.test' });
  assert.equal(typeof r, 'boolean');
  assert.equal(await notifyDecision(async () => [], 9, 'reject', 'No', {}), false);
});

test('Captain roster: only their approved events, short names, check-in state', async () => {
  const calls = [];
  const sql = async (s, ...v) => {
    const q = s.join('?'); calls.push(q);
    if (/SELECT 1 FROM events/.test(q)) return v[1] === 7 ? [{ '?column?': 1 }] : [];
    return [{ member_id: 3, full_name: 'Greg Hladik', checked_in_at: '2026-12-05T20:00:00Z', slug: 'abc', captain: true, badass: true }, { member_id: 4, full_name: 'Mike Smith', checked_in_at: null }];
  };
  assert.equal(await captainRoster(sql, 99, 5), null);
  const rows = await captainRoster(sql, 7, 5);
  assert.deepEqual(rows, [{ memberId: 3, name: 'Greg H.', checkedIn: true, slug: 'abc', captain: true, badass: true, role: undefined }, { memberId: 4, name: 'Mike S.', checkedIn: false, slug: null, captain: false, badass: false, role: undefined }]);
  assert.ok(calls.some(q => /payment_status = 'paid'/.test(q)));
  assert.ok(!JSON.stringify(rows).includes('Hladik'));
});

test('check-in is scoped to the Captain who owns the approved event', async () => {
  let q = '', vals;
  const sql = async (s, ...v) => { q += s.join('?') + '\n'; vals = v; return [{ roster_signup_id: 3 }]; };
  assert.equal(await setCheckin(sql, 7, 5, 3, true), true);
  assert.match(q, /INSERT INTO member_workouts/); // being checked in counts as that day's workout
  assert.match(q, /created_by_account_id/);
  assert.match(q, /status = 'approved'/);
  assert.match(q, /checked_in_at/);
  assert.equal(await setCheckin(async () => [], 7, 5, 3, false), false);
});

test('review API requires a reason to reject (before touching the database)', async () => {
  process.env.DATABASE_URL = 'postgres://u:p@localhost/none';
  const { handle } = await import('../lib/events-api.mjs');
  const post = body => handle(new Request('https://club.test/api/events?action=review', { method: 'POST', body: JSON.stringify(body) }));
  const token = 't'.repeat(30);
  const r = await post({ token, decision: 'reject', comment: '   ' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /reason/i);
  assert.equal((await post({ token, decision: 'nope' })).status, 400);
});

// ---- Nearby parks and trailheads (assets/map-places.js, loaded the way a browser does: as a classic script)
function loadPlaces(extra = {}) {
  const ctx = { setTimeout, clearTimeout, AbortController, encodeURIComponent, Map, Math, Number, Object, String, Array, Promise, ...extra };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../assets/map-places.js', import.meta.url), 'utf8'), ctx);
  return ctx.MacPlaces;
}
const center = { lat: 32.5632, lng: -97.1417 };
const fixture = { elements: [
  { type: 'way', id: 1, center: { lat: 32.5640, lon: -97.1420 }, tags: { name: 'Katherine Rose Memorial Park', leisure: 'park' } },
  { type: 'way', id: 2, center: { lat: 32.60, lon: -97.20 }, tags: { name: 'Katherine Rose Memorial Park', leisure: 'park' } },
  { type: 'node', id: 3, lat: 32.5700, lon: -97.1500, tags: { name: 'Walnut Creek Trailhead', highway: 'trailhead' } },
  { type: 'way', id: 4, center: { lat: 32.5650, lon: -97.1430 }, tags: { name: 'Private HOA Park', leisure: 'park', access: 'private' } },
  { type: 'way', id: 5, center: { lat: 32.5650, lon: -97.1430 }, tags: { leisure: 'park' } },
  { type: 'way', id: 6, center: { lat: 32.5650, lon: -97.1430 }, tags: { name: 'Some Pitch', leisure: 'pitch' } },
  { type: 'way', id: 7, center: { lat: 32.5650, lon: -97.1430 }, tags: { name: 'Odd', leisure: 'constructor' } },
  { type: 'relation', id: 8, tags: { name: 'No Geometry', leisure: 'park' } },
  { type: 'way', id: 9, center: { lat: 32.58, lon: -97.12 }, tags: { name: 'Big Nature Area', leisure: 'nature_reserve' } },
] };

test('parsePlaces keeps named public parks/trailheads, dedupes by name, sorts nearest first', () => {
  const P = loadPlaces();
  const out = P.parsePlaces(fixture, center, 12);
  assert.deepEqual(out.map(p => p.name), ['Katherine Rose Memorial Park', 'Walnut Creek Trailhead', 'Big Nature Area']);
  assert.equal(out[0].id, 'way/1');
  assert.equal(out[1].label, 'Trailhead');
  assert.equal(out[2].label, 'Nature reserve');
  assert.ok(out[0].distKm < out[1].distKm && out[1].distKm < out[2].distKm);
  assert.equal(P.parsePlaces(fixture, center, 2).length, 2);
  assert.deepEqual(P.parsePlaces(null, center), []);
});

test('buildQuery targets named parks and trailheads inside the view', () => {
  const q = loadPlaces().buildQuery({ south: 32.5, west: -97.2, north: 32.6, east: -97.1 });
  assert.match(q, /\[out:json\]/);
  assert.match(q, /32\.50000,-97\.20000,32\.60000,-97\.10000/);
  assert.match(q, /highway"="trailhead/);
  assert.match(q, /out center tags/);
});

test('fetchPlaces: too-large views return null, failures fall through to the mirror, results are cached', async () => {
  const urls = [];
  const fetchImpl = async (url, opt) => {
    urls.push(url);
    assert.equal(opt.method, 'POST');
    assert.match(opt.body, /^data=/);
    if (urls.length === 1) return { ok: false, status: 429 };
    return { ok: true, json: async () => fixture };
  };
  const P = loadPlaces();
  const view = { south: 32.5, west: -97.2, north: 32.6, east: -97.1 };
  assert.equal(await P.fetchPlaces({ south: 32, west: -98, north: 33, east: -97 }, center, { fetchImpl }), null);
  assert.equal(urls.length, 0);
  const list = await P.fetchPlaces(view, center, { fetchImpl });
  assert.equal(list[0].name, 'Katherine Rose Memorial Park');
  assert.equal(urls.length, 2);
  await P.fetchPlaces(view, center, { fetchImpl });
  assert.equal(urls.length, 2); // cached
  await assert.rejects(loadPlaces().fetchPlaces({ south: 1, west: 1, north: 1.1, east: 1.1 }, center, { fetchImpl: async () => { throw new Error('down'); } }), /down/);
});
