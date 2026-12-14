import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weeklyStart, presentPast } from '../lib/events-core.mjs';
import { rateEvent } from '../lib/events-store.mjs';

const clock = d => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: 'numeric', hour12: false }).format(d);

test('weekly repeat keeps 2:30 PM Chicago across the daylight-saving change', () => {
  const sun = new Date('2027-03-07T20:30:00Z'); // 2:30 PM CST
  for (let w = 1; w <= 12; w++) assert.equal(clock(weeklyStart(sun, w)), '14:30');
  assert.equal(weeklyStart(sun, 1).getTime() - sun.getTime(), 7 * 86400000 - 3600000);
});

test('members see the average rating on a past game; only the host sees the do-it-again count', () => {
  const row = { id: 1, sport: 'ultimate frisbee', starts_at: 'x', location_name: 'p', going: 4, attended: 3, my_stars: 5, my_again: true, avg_stars: 4.5, rating_count: 2, again_count: 2, joined: true };
  const member = presentPast({ ...row, hosted: false });
  assert.equal(member.myStars, 5);
  assert.equal(member.avgStars, 4.5);
  assert.equal(member.joined, true);
  assert.equal('againCount' in member, false);
  assert.equal(presentPast({ ...row, joined: false, hosted: false }).joined, false);
  const host = presentPast({ ...row, hosted: true });
  assert.equal(host.avgStars, 4.5);
  assert.equal(host.againCount, 2);
});

test('rating is refused unless the member RSVPd to a finished game', async () => {
  const calls = [];
  const none = async (s, ...v) => { calls.push(s.join('?')); return []; };
  assert.equal(await rateEvent(none, 7, 1, 9, { stars: 5 }), false);
  assert.equal(calls.length, 1);
  const yes = async (s) => { calls.push(s.join('?')); return [{}]; };
  assert.equal(await rateEvent(yes, 7, 1, 9, { stars: 4, again: true }), true);
});

test('portal wires past games (Games tab, Past filter), rating, duplicate and weekly repeat', () => {
  const h = readFileSync(new URL('../portal.html', import.meta.url), 'utf8');
  const g = readFileSync(new URL('../assets/games.js', import.meta.url), 'utf8');
  for (const needle of ['function duplicate', 'id="repeat"', 'repeatWeeks', 'id="gamesRoot"']) assert.ok(h.includes(needle), needle);
  for (const needle of ['function pastRow', "A + 'rate'", 'Do this again', 'Run it again', ' played', ' rating']) assert.ok(g.includes(needle), needle);
});

test('admin Today view is wired and owner-only', async () => {
  const { adminRoutes } = await import('../lib/admin-api.mjs');
  assert.equal(adminRoutes['admin-today'][0], 'GET');
  const h = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  for (const n of ['id="v-today"', "'today'", 'admin-today', 'function loadToday']) assert.ok(h.includes(n), n);
  const src = readFileSync(new URL('../lib/admin-api.mjs', import.meta.url), 'utf8');
  assert.match(src, /async function today[\s\S]{0,200}ownerSession/);
});
