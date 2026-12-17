import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildGa4Purchase, buildMetaPurchase, sendServerPurchase, conversionsConfigured } from '../lib/server-conversions.mjs';
import { recordCheckout } from '../lib/payment-complete.mjs';

const session = { id: 'cs_test_123', metadata: { billing_period: 'monthly', club_captain: 'false' }, amount_subtotal: 799, amount_total: 0 };
const purchase = { value: 7.99, currency: 'USD', chargedToday: 0, plan: 'monthly' };

test('GA4 purchase uses the Stripe session id as transaction_id so the browser event is deduplicated', () => {
  const b = buildGa4Purchase({ session, purchase, signupId: 42, source: 'facebook' });
  assert.equal(b.events[0].name, 'purchase');
  assert.equal(b.events[0].params.transaction_id, 'cs_test_123');
  assert.equal(b.events[0].params.value, 7.99);
  assert.equal(b.events[0].params.campaign_source, 'facebook');
  assert.equal(b.client_id, 'mac.42');
});

test('Meta Purchase uses the session id as event_id and sends only a hashed email', () => {
  const b = buildMetaPurchase({ session, purchase, email: ' Greg@Example.com ', evidence: { ip: '1.2.3.4', userAgent: 'UA' }, nowSec: 1000 });
  const e = b.data[0];
  assert.equal(e.event_id, 'cs_test_123'); assert.equal(e.event_name, 'Purchase'); assert.equal(e.event_time, 1000);
  assert.deepEqual(e.user_data.em, [createHash('sha256').update('greg@example.com').digest('hex')]);
  assert.ok(!JSON.stringify(b).includes('greg@example.com'));
  assert.equal(e.custom_data.value, 7.99); assert.equal(e.custom_data.charged_today, 0);
});

test('nothing is sent when not configured or when the visitor opted out', async () => {
  const calls = [];
  const f = async (...a) => { calls.push(a); return { ok: true }; };
  assert.equal(conversionsConfigured({}), false);
  assert.deepEqual(await sendServerPurchase({ session, purchase, signupId: 1, email: 'a@b.co' }, {}, f), { ok: true, ga4: 'skipped', meta: 'skipped' });
  const env = { GA4_API_SECRET: 's', META_CAPI_TOKEN: 't' };
  assert.equal((await sendServerPurchase({ session, purchase, signupId: 1, email: 'a@b.co', optOut: true }, env, f)).ga4, 'skipped');
  assert.equal(calls.length, 0);
});

test('sends to both services and reports a failure so the claim can be released', async () => {
  const urls = [];
  const ok = await sendServerPurchase({ session, purchase, signupId: 1, email: 'a@b.co' }, { GA4_API_SECRET: 's', META_CAPI_TOKEN: 't' }, async u => { urls.push(u); return { ok: true }; });
  assert.deepEqual(ok, { ok: true, ga4: 'sent', meta: 'sent' });
  assert.match(urls[0], /google-analytics\.com\/mp\/collect\?measurement_id=G-4NXZP3DL0R&api_secret=s/);
  assert.match(urls[1], /graph\.facebook\.com\/v21\.0\/1146083675004600\/events\?access_token=t/);
  const bad = await sendServerPurchase({ session, purchase, signupId: 1, email: 'a@b.co' }, { META_CAPI_TOKEN: 't' }, async () => { throw new Error('down'); });
  assert.equal(bad.ok, false); assert.equal(bad.meta, 'failed');
});

test('recordCheckout claims the conversion once and releases the claim when sending fails', async () => {
  const prev = { ...process.env };
  process.env.GA4_API_SECRET = 'secret';
  const realFetch = globalThis.fetch; let status = 500;
  globalThis.fetch = async () => ({ ok: status === 200 });
  const log = [];
  const sql = async (strings, ...v) => {
    const q = strings.join('?'); log.push(q);
    if (q.includes('UPDATE roster_signups SET\n      stripe_checkout_session_id')) return [{ id: 7, full_name: 'A B', email: 'a@b.co', payment_status: 'paid', qualified: false, club_captain: false }];
    if (q.includes('SET conversion_sent_at = now()')) return [{ email: 'a@b.co', utm_source: 'facebook', terms_evidence: { ip: '1.1.1.1', userAgent: 'UA' } }];
    return [];
  };
  try {
    const paid = { id: 'cs_test_9', client_reference_id: '7', payment_status: 'paid', status: 'complete', metadata: {}, amount_subtotal: 799, amount_total: 0 };
    await recordCheckout(paid, sql);
    assert.ok(log.some(q => q.includes('conversion_sent_at = NULL')), 'claim released after a failed send');
    log.length = 0; status = 200;
    await recordCheckout(paid, sql);
    assert.ok(log.some(q => q.includes('SET conversion_sent_at = now()')));
    assert.ok(!log.some(q => q.includes('conversion_sent_at = NULL')), 'claim kept after a good send');
  } finally { globalThis.fetch = realFetch; for (const k of ['GA4_API_SECRET']) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } }
});
