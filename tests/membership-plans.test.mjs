import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckout, checkoutConfigured } from '../lib/stripe-checkout.mjs';
import { membershipConfig, SANDBOX_MONTHLY_PRICE, SANDBOX_ANNUAL_PRICE, SANDBOX_PRODUCT } from '../lib/membership-plans.mjs';
import { setupStripeSandbox } from '../scripts/setup-stripe-sandbox.mjs';

test('monthly uses monthly price with founding discount; annual never discounts or accepts promo codes', async () => {
  const env = { STRIPE_SECRET_KEY: 'sk_test_mock' };
  const calls = [];
  const mock = async (url, options) => {
    calls.push(new URLSearchParams(options.body));
    return { ok: true, json: async () => ({ id: 'cs_test_mock', url: 'https://checkout.stripe.com/mock' }) };
  };
  const base = { signup: { id: 1, email: 'test@example.com' }, origin: 'https://example.com' };
  const monthly = await createCheckout({ ...base, billingPeriod: 'monthly' }, env, mock);
  assert.equal(monthly.foundingFreeMonth, true);
  assert.equal(calls[0].get('line_items[0][price]'), SANDBOX_MONTHLY_PRICE);
  assert.ok(calls[0].get('discounts[0][coupon]'));
  const annual = await createCheckout({ ...base, billingPeriod: 'annual' }, env, mock);
  assert.equal(annual.foundingFreeMonth, false);
  assert.equal(calls[1].get('line_items[0][price]'), SANDBOX_ANNUAL_PRICE);
  assert.equal(calls[1].get('discounts[0][coupon]'), null);
  assert.equal(calls[1].get('allow_promotion_codes'), null);
  assert.equal(calls[1].get('metadata[billing_period]'), 'annual');
  await assert.rejects(createCheckout({ ...base, billingPeriod: 'invalid' }, env, mock));
  assert.equal(checkoutConfigured(env), true);
  assert.equal(checkoutConfigured({ STRIPE_SECRET_KEY: 'sk_live_mock' }), false);
  assert.equal(membershipConfig({ STRIPE_SECRET_KEY: 'sk_live_mock' }).annual, '');
});

test('sandbox migration carries redemption count and scopes discount to base product', async () => {
  const calls = [];
  let createdCoupon;
  await setupStripeSandbox({ STRIPE_SECRET_KEY: 'sk_live_mock' }, async () => { throw new Error('live call'); });
  const mock = async (url, options) => {
    const path = new URL(url).pathname;
    const params = new URLSearchParams(options.body);
    calls.push({ path, method: options.method, params });
    let data;
    let status = 200;
    if (path.includes('/prices/') && !path.endsWith('/prices')) {
      const monthly = url.endsWith(SANDBOX_MONTHLY_PRICE);
      data = { active: true, livemode: false, product: SANDBOX_PRODUCT, currency: 'usd', unit_amount: monthly ? 799 : 7999, recurring: { interval: monthly ? 'month' : 'year', interval_count: 1 } };
    } else if (path.includes('/products/')) data = { livemode: false };
    else if (path.endsWith('/prices')) {
      const monthly = new URL(url).searchParams.get('lookup_keys[]')?.includes('monthly');
      data = { data: [{ active: true, livemode: false, product: 'mac_club_captain_v1', currency: 'usd', unit_amount: monthly ? 700 : 8400, recurring: { interval: monthly ? 'month' : 'year', interval_count: 1 } }] };
    } else if (path.endsWith('mac_starting_lineup_monthly_v2')) { status = createdCoupon ? 200 : 404; data = createdCoupon || {}; }
    else if (path.endsWith('mac_monthly_founders_20_v1')) data = options.method === 'DELETE' ? { deleted: true } : { times_redeemed: 3 };
    else if (path.endsWith('/coupons')) {
      assert.equal(params.get('max_redemptions'), '17');
      assert.equal(params.get('applies_to[products][0]'), SANDBOX_PRODUCT);
      assert.equal(params.get('name'), 'THE STARTING LINEUP');
      data = createdCoupon = { livemode: false, percent_off: 100, duration: 'once', max_redemptions: 17, name: 'THE STARTING LINEUP', applies_to: { products: [SANDBOX_PRODUCT] }, metadata: { previous_redemptions: '3' } };
    }
    return { ok: status === 200, status, json: async () => data };
  };
  await setupStripeSandbox({ STRIPE_SECRET_KEY: 'sk_test_mock' }, mock);
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path.endsWith('mac_monthly_founders_20_v1')));
});

test('Captain uses a separate recurring price and requires a product-scoped founding coupon', async () => {
  for (const period of ['monthly', 'annual']) {
    let posted;
    const mock = async (url, options) => {
      let body;
      if (url.includes('prices?')) body = { data: [{ id: 'price_captain', active: true, currency: 'usd', unit_amount: period === 'annual' ? 8400 : 700, recurring: { interval: period === 'annual' ? 'year' : 'month' } }] };
      else if (url.includes('/coupons/')) body = { applies_to: { products: [SANDBOX_PRODUCT] } };
      else if (url.includes('/prices/')) body = { product: SANDBOX_PRODUCT };
      else { posted = new URLSearchParams(options.body); body = { id: 'cs_test', url: 'https://checkout.stripe.com/test' }; }
      return { ok: true, json: async () => body };
    };
    const result = await createCheckout({ signup: { id: 1, email: 'test@example.com' }, origin: 'https://example.com', billingPeriod: period, clubCaptain: true }, { STRIPE_SECRET_KEY: 'sk_test_mock' }, mock);
    assert.equal(posted.get('line_items[1][price]'), 'price_captain');
    assert.equal(posted.get('metadata[club_captain]'), 'true');
    assert.equal(posted.get('allow_promotion_codes'), null);
    assert.equal(result.foundingFreeMonth, period === 'monthly');
  }
  await assert.rejects(createCheckout({ signup: { id: 1 }, origin: 'https://example.com', clubCaptain: true }, { STRIPE_SECRET_KEY: 'sk_test_mock' }, async url => ({ ok: true, json: async () => url.includes('prices?') ? { data: [{ id: 'p', active: true, currency: 'usd', unit_amount: 700, recurring: { interval: 'month' } }] } : {} })), /restricted to base/);
});
