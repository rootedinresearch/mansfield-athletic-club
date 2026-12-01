import { membershipConfig, SANDBOX_PRODUCT } from '../lib/membership-plans.mjs';

export async function setupStripeSandbox(env = process.env, fetchImpl = fetch) {
  // Never provision or change live Stripe resources from a deployment build.
  if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '')) return;
  const plans = membershipConfig(env);
  async function stripe(path, params) {
    const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
      method: params ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params ? new URLSearchParams(params).toString() : undefined,
      signal: AbortSignal.timeout(10000),
    });
    const data = await r.json();
    return { ok: r.ok, status: r.status, data };
  }
  for (const [period, amount, interval] of [['monthly', 799, 'month'], ['annual', 7999, 'year']]) {
    const { ok, data } = await stripe(`prices/${encodeURIComponent(plans[period])}`);
    const product = typeof data.product === 'string' ? data.product : data.product?.id;
    if (!ok || data.livemode !== false || !data.active || data.currency !== 'usd' || data.unit_amount !== amount ||
        data.recurring?.interval !== interval || data.recurring?.interval_count !== 1 || product !== SANDBOX_PRODUCT) {
      throw new Error(`Stripe sandbox ${period} price validation failed.`);
    }
  }
  let coupon = await stripe(`coupons/${encodeURIComponent(plans.coupon)}`);
  if (coupon.status === 404 || coupon.data?.error?.code === 'resource_missing') {
    coupon = await stripe('coupons', { id: plans.coupon, name: 'Founding monthly members: first month free',
      percent_off: '100', duration: 'once', max_redemptions: '20' });
  }
  if (!coupon.ok || coupon.data.livemode !== false || coupon.data.percent_off !== 100 || coupon.data.duration !== 'once' || coupon.data.max_redemptions !== 20) {
    throw new Error(`Stripe sandbox founding coupon validation failed (HTTP ${coupon.status}; code ${coupon.data?.error?.code || 'none'}; detail ${String(coupon.data?.error?.message || coupon.data?.message || '').replace(/(?:sk|rk|whsec)_[A-Za-z0-9_]+/g, '[redacted]').slice(0, 300)}; percent ${coupon.data.percent_off ?? 'missing'}; duration ${coupon.data.duration || 'missing'}; cap ${coupon.data.max_redemptions ?? 'missing'}; live ${coupon.data.livemode ?? 'missing'}).`);
  }
  console.log('Stripe sandbox: monthly $7.99, annual $79.99 verified; founding first invoice free for monthly only.');
}
