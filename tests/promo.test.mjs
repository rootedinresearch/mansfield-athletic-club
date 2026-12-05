import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createCheckout, lookupPromotion } from '../lib/stripe-checkout.mjs';
import { checkPromo } from '../lib/promo-api.mjs';
import { createSignupHandler } from '../lib/signup-handler.mjs';

const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x' };
function stripeFake({ promoFree = true } = {}) {
  const sessions = []; let captainCoupon = false;
  const fn = async (url, opts = {}) => {
    const u = new URL(url); const path = u.pathname.replace('/v1/', ''); const method = opts.method || 'GET';
    const ok = body => ({ ok: true, json: async () => body }); const no = () => ({ ok: false, json: async () => ({}) });
    if (path === 'prices' && method === 'GET') return ok({ data: [{ id: 'price_cap', active: true, currency: 'usd', unit_amount: 700, recurring: { interval: 'month' }, product: 'prod_cap' }] });
    if (path === 'promotion_codes') return ok({ data: [{ id: 'promo_1', code: 'FREE1', active: true, max_redemptions: null, times_redeemed: 0, coupon: 'co_1' }] });
    if (path === 'coupons/co_1') return ok({ valid: true, percent_off: promoFree ? 100 : 25 });
    if (path === 'coupons/mac_captain_first_month_free_v1') return captainCoupon ? ok({ valid: true }) : no();
    if (path === 'coupons' && method === 'POST') { captainCoupon = true; return ok({ id: 'mac_captain_first_month_free_v1' }); }
    if (path === 'checkout/sessions' && method === 'POST') { const p = new URLSearchParams(opts.body); sessions.push(p); return ok({ id: 'cs_1', url: 'https://checkout/x' }); }
    return no();
  };
  fn.sessions = sessions; return fn;
}
const sign = { signup: { id: 1, email: 'a@b.co' }, origin: 'https://x' };

test('a free promo code is pre-applied and also makes the first Captain month free', async () => {
  const f = stripeFake();
  const promo = await lookupPromotion('FREE1', env, f);
  assert.deepEqual({ id: promo.id, free: promo.free }, { id: 'promo_1', free: true });
  const r = await createCheckout({ ...sign, clubCaptain: true, promo }, env, f);
  assert.equal(r.promo, true);
  const p = f.sessions[0];
  assert.equal(p.get('discounts[0][promotion_code]'), 'promo_1');
  assert.equal(p.get('discounts[1][coupon]'), 'mac_captain_first_month_free_v1');
});
test('without Captain there is no Captain coupon; a partial promo never zeroes Captain; annual ignores promos', async () => {
  let f = stripeFake();
  await createCheckout({ ...sign, promo: await lookupPromotion('FREE1', env, f) }, env, f);
  assert.equal(f.sessions[0].get('discounts[1][coupon]'), null);
  f = stripeFake({ promoFree: false });
  const partial = await lookupPromotion('FREE1', env, f); assert.equal(partial.free, false);
  await createCheckout({ ...sign, clubCaptain: true, promo: partial }, env, f);
  assert.equal(f.sessions[0].get('discounts[0][promotion_code]'), 'promo_1'); assert.equal(f.sessions[0].get('discounts[1][coupon]'), null);
  f = stripeFake();
  await createCheckout({ ...sign, billingPeriod: 'annual', promo: { id: 'promo_1', code: 'FREE1', free: true } }, { ...env, STRIPE_PRICE_ID_ANNUAL: 'price_a' }, f).catch(() => {});
  assert.ok(!f.sessions.some(p => p.get('discounts[0][promotion_code]')));
});
test('bad promo codes never reach Stripe', async () => {
  const f = async () => { throw new Error('should not call'); };
  assert.equal(await lookupPromotion('no spaces!', env, f), null);
  assert.equal(await lookupPromotion('', env, f), null);
});
test('promo-check: referral codes need a live code with room; other codes go to Stripe', async () => {
  const sql = async () => [{ '?column?': 1 }];
  assert.deepEqual(await checkPromo(sql, 'mac-k7p2qx'), { valid: true, kind: 'referral', code: 'MAC-K7P2QX', free: true });
  assert.deepEqual(await checkPromo(async () => [], 'MAC-K7P2QX'), { valid: false });
  const r = await checkPromo(sql, 'FREE1', async c => ({ code: c, free: true, percentOff: 100, amountOff: null }));
  assert.equal(r.valid, true); assert.equal(r.kind, 'promo');
  assert.deepEqual(await checkPromo(sql, 'NOPE', async () => null), { valid: false });
});
test('signup keeps terms evidence (ip, browser, page) and treats a typed MAC code as the referral', async () => {
  let saved;
  const h = createSignupHandler(async c => { saved = c; return { id: 9, inserted: true }; });
  const payload = { elapsedMs: 20000, name: 'A B', phone: '', email: 'a@b.co', competitions: '', pageUrl: 'https://x/join?q=1', requestId: randomUUID(), termsAccepted: true,
    promoCode: 'mac-k7p2qx', termsMeta: { label: 'I agree to the full Terms and Conditions.', acceptedAt: '2026-12-05T21:00:00Z', tz: 'America/Chicago', tzOffsetMin: 360, screen: '1920x1080', lang: 'en-US' },
    quiz: { man: 'yes', age: 'yes', local: 'yes', athlete: 'yes', mile: 'yes', commit: 'yes', afford: 'yes' } };
  const res = await h(new Request('https://x/api/signup', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'TestBrowser/1', origin: 'https://x' }, body: JSON.stringify(payload) }));
  assert.equal(res.status, 200);
  assert.equal(saved.termsIp, '203.0.113.9'); assert.equal(saved.refCode, 'MAC-K7P2QX');
  assert.equal(saved.termsEvidence.userAgent, 'TestBrowser/1'); assert.equal(saved.termsEvidence.tz, 'America/Chicago'); assert.equal(saved.termsEvidence.termsVersion, '2026-12-05-v9');
  assert.ok(saved.termsEvidence.serverAcceptedAt);
});
