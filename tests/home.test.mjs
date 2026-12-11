import test from 'node:test';
import assert from 'node:assert/strict';
import { homeStats, MONTH_GOAL, weekStartOf, addDays } from '../lib/home.mjs';

// 2026-12-02 is a Wednesday, so the week runs Sun 2026-11-29 to Sat 2026-12-05.
test('goal matches the club rule: two a month on average', () => { assert.equal(MONTH_GOAL, 2); });

test('weeks run Sunday to Saturday', () => {
  assert.equal(weekStartOf('2026-12-02'), '2026-11-29');
  assert.equal(weekStartOf('2026-11-29'), '2026-11-29');
  assert.equal(weekStartOf('2026-12-05'), '2026-11-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('counts distinct days across week, month, year and all time', () => {
  const s = homeStats(['2026-12-01', '2026-12-01', '2026-11-30', '2026-11-10', '2025-06-01'], '2026-12-02');
  assert.deepEqual([s.week, s.month, s.year, s.allTime], [2, 1, 3, 4]);
});

test('ignores future days and junk values', () => {
  const s = homeStats(['2026-12-03', 'not a date', '2026-12-02'], '2026-12-02');
  assert.equal(s.allTime, 1);
});

test('streak counts consecutive months that hit two, and does not reset mid-month', () => {
  const days = ['2026-11-22', '2026-11-23', '2026-10-15', '2026-10-16', '2026-09-08', '2026-09-09'];
  assert.equal(homeStats(days, '2026-12-02').streak, 3, 'this month empty so far: previous 3 months still count');
  assert.equal(homeStats([...days, '2026-12-01', '2026-12-02'], '2026-12-02').streak, 4, 'this month met: it counts too');
  assert.equal(homeStats(['2026-11-22'], '2026-12-02').streak, 0, 'a month with one move breaks the streak');
});

test('home and workout log require a session', async () => {
  process.env.DATABASE_URL = 'postgres://user:pw@localhost/none';
  const { handle } = await import('../lib/account-api.mjs');
  const get = await handle(new Request('https://club.test/api/account?action=home'));
  assert.equal(get.status, 401);
  const post = await handle(new Request('https://club.test/api/account?action=workout-log', { method: 'POST', headers: { origin: 'https://club.test' }, body: '{"on":true}' }));
  assert.equal(post.status, 401);
});
