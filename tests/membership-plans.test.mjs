import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckout, checkoutConfigured } from '../lib/stripe-checkout.mjs';
import { membershipConfig, SANDBOX_MONTHLY_PRICE, SANDBOX_ANNUAL_PRICE, SANDBOX_PRODUCT } from '../lib/membership-plans.mjs';
import { setupStripeSandbox } from '../scripts/setup-stripe-sandbox.mjs';

test('monthly uses monthly price with founding discount; annual never discounts or accepts promo codes', async () => {
  const env = { STRIPE_SECRET_KEY: 'sk_test_mock', TRIAL_DAYS: '0' };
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
    const result = await createCheckout({ signup: { id: 1, email: 'test@example.com' }, origin: 'https://example.com', billingPeriod: period, clubCaptain: true }, { TRIAL_DAYS: '0', STRIPE_SECRET_KEY: 'sk_test_mock' }, mock);
    assert.equal(posted.get('line_items[1][price]'), 'price_captain');
    assert.equal(posted.get('metadata[club_captain]'), 'true');
    assert.equal(posted.get('allow_promotion_codes'), null);
    assert.equal(result.foundingFreeMonth, period === 'monthly');
  }
  await assert.rejects(createCheckout({ signup: { id: 1 }, origin: 'https://example.com', clubCaptain: true }, { TRIAL_DAYS: '0', STRIPE_SECRET_KEY: 'sk_test_mock' }, async url => ({ ok: true, json: async () => url.includes('prices?') ? { data: [{ id: 'p', active: true, currency: 'usd', unit_amount: 700, recurring: { interval: 'month' } }] } : {} })), /restricted to base/);
});

import { stripeSecretKey, isLiveMode, LIVE_MONTHLY_PRICE, LIVE_ANNUAL_PRICE, LIVE_FOUNDING_COUPON, LIVE_MEMBERSHIP_PRODUCT } from '../lib/membership-plans.mjs';

test('live key is never used unless Production AND LIVE_PAYMENTS_ENABLED=1', () => {
  const live = 'sk_live_mock';
  const sandbox = 'sk_test_mock';
  // Production, key present, switch off -> sandbox
  assert.equal(stripeSecretKey({ VERCEL_ENV: 'production', LIVE_STRIPE_SECRET_KEY: live, STRIPE_SECRET_KEY: sandbox }), sandbox);
  // Preview with switch on -> still sandbox
  assert.equal(stripeSecretKey({ VERCEL_ENV: 'preview', LIVE_PAYMENTS_ENABLED: '1', LIVE_STRIPE_SECRET_KEY: live, STRIPE_SECRET_KEY: sandbox }), sandbox);
  // Live key mistakenly in STRIPE_SECRET_KEY on Preview -> refused
  assert.equal(stripeSecretKey({ VERCEL_ENV: 'preview', LIVE_PAYMENTS_ENABLED: '1', STRIPE_SECRET_KEY: live }), '');
  // Production + switch -> live
  const on = { VERCEL_ENV: 'production', LIVE_PAYMENTS_ENABLED: '1', LIVE_STRIPE_SECRET_KEY: live, STRIPE_SECRET_KEY: sandbox };
  assert.equal(stripeSecretKey(on), live);
  assert.equal(isLiveMode(on), true);
  assert.equal(isLiveMode({ STRIPE_SECRET_KEY: sandbox }), false);
});

test('live mode uses live catalog, ignores env overrides, and validates price and coupon scope', async () => {
  const env = { TRIAL_DAYS: '0', VERCEL_ENV: 'production', LIVE_PAYMENTS_ENABLED: '1', LIVE_STRIPE_SECRET_KEY: 'sk_live_mock', STRIPE_PRICE_ID: 'price_sandbox', STRIPE_FOUNDING_COUPON_ID: 'sandbox_coupon' };
  assert.equal(membershipConfig(env).monthly, LIVE_MONTHLY_PRICE);
  assert.equal(membershipConfig(env).coupon, LIVE_FOUNDING_COUPON);
  const posts = [];
  const mk = ({ couponProducts = [LIVE_MEMBERSHIP_PRODUCT], livemode = true } = {}) => async (url, o) => {
    const path = new URL(url).pathname;
    if (path.includes('/prices/')) {
      const monthly = path.endsWith(LIVE_MONTHLY_PRICE);
      return { ok: true, json: async () => ({ livemode, active: true, product: LIVE_MEMBERSHIP_PRODUCT, currency: 'usd', unit_amount: monthly ? 799 : 7999, recurring: { interval: monthly ? 'month' : 'year' } }) };
    }
    if (path.includes('/coupons/')) return { ok: true, json: async () => ({ livemode: true, percent_off: 100, duration: 'once', applies_to: { products: couponProducts } }) };
    posts.push(new URLSearchParams(o.body));
    return { ok: true, json: async () => ({ id: 'cs_live_mock', url: 'https://checkout.stripe.com/x' }) };
  };
  const base = { signup: { id: 1, email: 'a@b.com' }, origin: 'https://example.com' };
  const monthly = await createCheckout({ ...base, billingPeriod: 'monthly' }, env, mk());
  assert.equal(monthly.foundingFreeMonth, true);
  assert.equal(posts[0].get('line_items[0][price]'), LIVE_MONTHLY_PRICE);
  assert.equal(posts[0].get('discounts[0][coupon]'), LIVE_FOUNDING_COUPON);
  const annual = await createCheckout({ ...base, billingPeriod: 'annual' }, env, mk());
  assert.equal(annual.foundingFreeMonth, false);
  assert.equal(posts[1].get('line_items[0][price]'), LIVE_ANNUAL_PRICE);
  assert.equal(posts[1].get('discounts[0][coupon]'), null);
  // coupon not restricted to base product -> refuse
  await assert.rejects(createCheckout({ ...base, billingPeriod: 'monthly' }, env, mk({ couponProducts: ['other'] })), /restricted to base/);
  // price that is not live-mode -> refuse
  await assert.rejects(createCheckout({ ...base, billingPeriod: 'monthly' }, env, mk({ livemode: false })), /Live membership price invalid/);
});

test('sandbox setup in Production with live payments enabled still validates sandbox IDs, not live ones', async () => {
  const seen = [];
  const mock = async (url) => {
    seen.push(url);
    throw new Error('stop after first call');
  };
  await assert.rejects(setupStripeSandbox({ VERCEL_ENV: 'production', LIVE_PAYMENTS_ENABLED: '1', LIVE_STRIPE_SECRET_KEY: 'sk_live_mock', STRIPE_SECRET_KEY: 'sk_test_mock' }, mock), /stop after first call/);
  assert.ok(seen[0].endsWith(SANDBOX_MONTHLY_PRICE));
});
