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

test('build validates test prices and initializes coupon, never changes live resources', async () => {
  let calls = 0;
  await setupStripeSandbox({ STRIPE_SECRET_KEY: 'sk_live_mock' }, async () => { calls++; });
  assert.equal(calls, 0);
  const mock = async (url, options) => {
    calls++;
    if (url.includes('/prices/')) {
      const monthly = url.endsWith(SANDBOX_MONTHLY_PRICE);
      return { ok: true, status: 200, json: async () => ({ active: true, livemode: false, product: SANDBOX_PRODUCT, currency: 'usd', unit_amount: monthly ? 799 : 7999, recurring: { interval: monthly ? 'month' : 'year', interval_count: 1 } }) };
    }
    if (options.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    const params = new URLSearchParams(options.body);
    assert.equal(params.get('percent_off'), '100'); assert.equal(params.get('max_redemptions'), '20');
    return { ok: true, status: 200, json: async () => ({ livemode: false, percent_off: 100, duration: 'once', max_redemptions: 20 }) };
  };
  await setupStripeSandbox({ STRIPE_SECRET_KEY: 'sk_test_mock' }, mock);
  assert.equal(calls, 4);
  await assert.rejects(setupStripeSandbox({ STRIPE_SECRET_KEY: 'sk_test_mock' }, async () => ({ ok: true, json: async () => ({ livemode: true }) })), /price validation failed/);
});
