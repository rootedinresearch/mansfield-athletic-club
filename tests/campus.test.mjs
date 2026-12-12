import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanCampus, summarize, CAMPUSES, SPORTS, ROLES } from '../lib/campus.mjs';

const ok = { campus: 'arlington', name: ' Sam  ', email: 'Sam@Example.com ', role: 'student', sports: ['basketball', 'soccer', 'basketball', 'bogus'], note: '  evenings ', over18: true };
const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');

test('cleanCampus trims, lowercases the email, de-duplicates and filters sports', () => {
  assert.deepEqual(cleanCampus(ok), { campus: 'arlington', campusKey: 'arlington', campusName: '', name: 'Sam', email: 'sam@example.com', role: 'student', sports: ['basketball', 'soccer'], note: 'evenings' });
  for (const r of Object.keys(ROLES)) assert.equal(cleanCampus({ ...ok, role: r }).role, r);
});

test('cleanCampus rejects bad input', () => {
  assert.ok(cleanCampus({ ...ok, campus: 'nowhere' }).error);
  assert.ok(cleanCampus({ ...ok, campus: '__proto__' }).error);
  assert.ok(cleanCampus({ ...ok, name: '' }).error);
  assert.ok(cleanCampus({ ...ok, email: 'nope' }).error);
  assert.ok(cleanCampus({ ...ok, role: 'admin' }).error);
  assert.ok(cleanCampus({ ...ok, over18: false }).error);
  assert.ok(cleanCampus({ ...ok, over18: 'true' }).error);
});

test('campus requests need a campus name, no role, and key on the lowercased name', () => {
  const r = cleanCampus({ campus: 'other', campusName: ' Some  College ', name: 'Lee', email: 'lee@example.com', over18: true });
  assert.equal(r.campusKey, 'other:some college');
  assert.equal(r.role, '');
  assert.ok(cleanCampus({ campus: 'other', campusName: '', name: 'Lee', email: 'lee@example.com', over18: true }).error);
});

test('summarize counts per campus and ranks sports', () => {
  const s = summarize([
    { campus: 'arlington', sports: 'basketball,soccer' }, { campus: 'arlington', sports: 'basketball' },
    { campus: 'other', campus_name: 'Elsewhere', sports: '' },
  ]);
  assert.equal(s.total, 3);
  assert.deepEqual(s.byCampus, { 'Arlington Campus Pickup': 2, 'Request: Elsewhere': 1 });
  assert.deepEqual(s.topSports[0], { sport: 'basketball', label: 'Basketball', n: 2 });
});

test('the Arlington page lists every sport and carries no school names or marks', async () => {
  const page = await read('campus-arlington.html'), hub = await read('campus.html');
  for (const k of Object.keys(SPORTS)) assert.ok(page.includes(`value="${k}"`), `sport checkbox ${k}`);
  for (const html of [page, hub, await read('assets/campus.css'), await read('assets/campus.js')]) {
    assert.doesNotMatch(html, /\bUTA\b|Maverick|\bMavs?\b|University of Texas|\bUT Arlington|uta\.edu/i, 'no school names or marks');
  }
  assert.match(page, /not affiliated with, sponsored by or endorsed by any university/i);
  assert.doesNotMatch(page.replace(/https:\/\/mansfield-athletic-club\.vercel\.app/g, ''), /mansfield|athletic club|href="\/(join|portal|about)\b/i, 'campus page does not link into the Mansfield club');
  assert.ok(Object.hasOwn(CAMPUSES, 'arlington'));
});

test('routing: clean campus URL is rewritten and the flat file URL redirects', async () => {
  const v = JSON.parse(await read('vercel.json'));
  assert.ok(v.rewrites.some(r => r.source === '/campus/arlington' && r.destination === '/campus-arlington.html'));
  assert.ok(v.redirects.some(r => r.source === '/campus-arlington' && r.destination === '/campus/arlington'));
});
