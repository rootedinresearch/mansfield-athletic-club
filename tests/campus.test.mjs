import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanCampus, cleanStart, cleanPrefs, cleanAgree, summarize, CAMPUSES, SPORTS, ROLES, PLANS, TRIAL_DAYS } from '../lib/campus.mjs';
import { createCampusCheckout } from '../lib/campus-billing.mjs';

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
  const page = await read('campus/arlington.html'), hub = await read('campus.html');
  for (const k of Object.keys(SPORTS)) assert.ok(page.includes(`value="${k}"`), `sport checkbox ${k}`);
  for (const html of [page, hub, await read('campus/terms.html'), await read('assets/campus.css'), await read('assets/campus.js')]) {
    assert.doesNotMatch(html, /\bUTA\b|Maverick|\bMavs?\b|University of Texas|\bUT Arlington|uta\.edu/i, 'no school names or marks');
  }
  assert.match(page, /not affiliated with, sponsored by or endorsed by any university/i);
  assert.doesNotMatch(page.replace(/https:\/\/mansfield-athletic-club\.vercel\.app/g, ''), /mansfield|athletic club|href="\/(join|portal|about)\b/i, 'campus page does not link into the Mansfield club');
  assert.ok(Object.hasOwn(CAMPUSES, 'arlington'));
});

test('paid signup: step validators', () => {
  assert.deepEqual(cleanStart({ campus: 'arlington', name: ' Sam ', email: 'Sam@Example.com', source: 'fb' }), { campus: 'arlington', campusKey: 'arlington', name: 'Sam', email: 'sam@example.com', source: 'fb' });
  assert.ok(cleanStart({ campus: 'other', name: 'a', email: 'a@b.co' }).error, 'only real campuses start a paid signup');
  assert.ok(cleanStart({ campus: 'arlington', name: '', email: 'a@b.co' }).error);
  assert.ok(cleanStart({ campus: 'arlington', name: 'a', email: 'nope' }).error);
  assert.deepEqual(cleanPrefs({ role: 'alum', sports: ['soccer', 'x'], note: ' hi ' }), { role: 'alum', sports: ['soccer'], note: 'hi' });
  assert.ok(cleanPrefs({ role: 'admin' }).error);
});

test('paid signup: step 3 needs a plan and all three acknowledgements', () => {
  const ok = { plan: 'annual', over18: true, access: true, terms: true };
  assert.deepEqual(cleanAgree(ok), { plan: 'annual' });
  assert.deepEqual(cleanAgree({ ...ok, plan: 'monthly' }), { plan: 'monthly' });
  for (const k of ['over18', 'access', 'terms']) assert.ok(cleanAgree({ ...ok, [k]: false }).error, k);
  assert.ok(cleanAgree({ ...ok, terms: 'true' }).error);
  assert.ok(cleanAgree({ ...ok, plan: 'free' }).error);
});

test('pricing is $4.99 a month, $19.99 a year, 14-day trial', () => {
  assert.equal(PLANS.monthly.cents, 499); assert.equal(PLANS.annual.cents, 1999); assert.equal(TRIAL_DAYS, 14);
});

test('checkout session: subscription, 14-day trial, card required, campus metadata on both session and subscription', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? new URLSearchParams(init.body) : null });
    if (String(url).includes('/prices?')) return Response.json({ data: [{ id: 'price_x' }] });
    return Response.json({ id: 'cs_1', url: 'https://checkout.stripe.test/c' });
  };
  const env = { STRIPE_SECRET_KEY: 'sk_test_abc' };
  const out = await createCampusCheckout({ row: { id: 7, email: 'a@b.co', campus: 'arlington' }, plan: 'annual', origin: 'https://site.test' }, env, fetchImpl);
  assert.equal(out.url, 'https://checkout.stripe.test/c');
  const b = calls.at(-1).body;
  assert.equal(b.get('mode'), 'subscription'); assert.equal(b.get('line_items[0][price]'), 'price_x');
  assert.equal(b.get('subscription_data[trial_period_days]'), '14'); assert.equal(b.get('payment_method_collection'), 'always');
  assert.equal(b.get('metadata[kind]'), 'campus'); assert.equal(b.get('subscription_data[metadata][kind]'), 'campus');
  assert.equal(b.get('metadata[campus_signup_id]'), '7');
  assert.equal(b.get('success_url'), 'https://site.test/campus/arlington?checkout=success');
});

test('price is created once by lookup key when missing, never from a hardcoded id', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push([String(url), init?.body ? new URLSearchParams(init.body) : null]); return String(url).includes('/prices?') ? Response.json({ data: [] }) : Response.json({ id: 'price_new' }); };
  const { ensureCampusPrice } = await import('../lib/campus-billing.mjs');
  assert.equal(await ensureCampusPrice('monthly', { STRIPE_SECRET_KEY: 'sk_test_abc' }, fetchImpl), 'price_new');
  const make = seen.at(-1)[1];
  assert.equal(make.get('unit_amount'), '499'); assert.equal(make.get('recurring[interval]'), 'month'); assert.equal(make.get('lookup_key'), 'campus_monthly_v1');
});

test('the signup page is three steps and the terms carry the access and no-warranty language', async () => {
  const page = await read('campus/arlington.html'), terms = await read('campus/terms.html');
  for (const n of [1, 2, 3]) assert.ok(page.includes(`data-step="${n}"`), `step ${n}`);
  assert.match(page, /Where do we send the games\?/);
  assert.match(page, /\$4\.99/); assert.match(page, /\$19\.99/); assert.match(page, /14-day/);
  assert.match(page, /responsible for having access and permission/);
  assert.match(terms, /make no warranties or promises about any location/i);
  assert.match(terms, /students or residents may use/i);
  assert.match(terms, /RELEASE AND AGREE NOT TO SUE/);
});

test('routing: the campus page is a real file, so clean URLs serve /campus/arlington with no rewrite', async () => {
  await read('campus/arlington.html'); await read('campus/terms.html');
  const v = JSON.parse(await read('vercel.json'));
  assert.equal(v.cleanUrls, true);
  assert.ok(!(v.rewrites || []).some(r => r.source.startsWith('/campus')));
});
