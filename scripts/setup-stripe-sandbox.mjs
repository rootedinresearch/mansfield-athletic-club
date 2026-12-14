import { membershipConfig, SANDBOX_PRODUCT, LEGACY_FOUNDING_COUPON } from '../lib/membership-plans.mjs';

export async function setupStripeSandbox(env = process.env, fetchImpl = fetch) {
  // Never provision or change live Stripe resources from a deployment build.
  if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '')) return;
  // Sandbox provisioning always uses the sandbox catalog, even when Production has live payments enabled.
  const plans = membershipConfig({ ...env, LIVE_PAYMENTS_ENABLED: undefined, LIVE_STRIPE_SECRET_KEY: undefined });
  async function stripe(path, params, method) {
    const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
      method: method || (params ? 'POST' : 'GET'),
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
  const productId = 'mac_club_captain_v1';
  let product = await stripe(`products/${productId}`);
  if (product.status === 404 || product.data?.error?.code === 'resource_missing') {
    product = await stripe('products', { id: productId, name: 'Club Captain', description: 'Help organize pickup games and competitive recreational games.' });
  }
  if (!product.ok || product.data.livemode !== false) throw new Error('Stripe sandbox Captain product setup failed.');
  for (const [key, amount, interval] of [[plans.captainMonthly, 700, 'month'], [plans.captainAnnual, 8400, 'year']]) {
    const query = new URLSearchParams({ 'lookup_keys[]': key });
    let prices = await stripe(`prices?${query}`);
    if (!prices.ok) throw new Error('Stripe sandbox Captain prices unavailable.');
    let price = prices.data.data?.[0];
    if (!price) {
      const created = await stripe('prices', { product: productId, currency: 'usd', unit_amount: String(amount), 'recurring[interval]': interval, lookup_key: key });
      if (!created.ok) throw new Error('Stripe sandbox Captain price creation failed.');
      price = created.data;
    }
    if (price.livemode !== false || !price.active || price.product !== productId || price.unit_amount !== amount || price.currency !== 'usd' || price.recurring?.interval !== interval || price.recurring?.interval_count !== 1) throw new Error('Stripe sandbox Captain price validation failed.');
  }
  let coupon = await stripe(`coupons/${encodeURIComponent(plans.coupon)}?expand[]=applies_to`);
  if (coupon.status === 404 || coupon.data?.error?.code === 'resource_missing') {
    const old = await stripe(`coupons/${LEGACY_FOUNDING_COUPON}`);
    if (!old.ok && old.status !== 404 && old.data?.error?.code !== 'resource_missing') throw new Error('Stripe sandbox legacy redemption count unavailable.');
    const used = old.ok && !old.data.deleted ? Number(old.data.times_redeemed || 0) : 0;
    const remaining = 20 - used;
    if (remaining <= 0) throw new Error('Stripe sandbox founding offer exhausted; disable the offer before adding Captain.');
    coupon = await stripe('coupons', { id: plans.coupon, name: 'THE STARTING LINEUP',
      percent_off: '100', duration: 'once', max_redemptions: String(remaining),
      'applies_to[products][0]': SANDBOX_PRODUCT,
      'metadata[previous_redemptions]': String(used),
      'metadata[tagline]': 'Twenty guys. The original roster. Where Mansfield Athletic Club began.' });
  }
  if (coupon.ok) coupon = await stripe(`coupons/${encodeURIComponent(plans.coupon)}?expand[]=applies_to`);
  if (!coupon.ok || coupon.data.livemode !== false || coupon.data.percent_off !== 100 || coupon.data.duration !== 'once' ||
      coupon.data.name !== 'THE STARTING LINEUP' || coupon.data.max_redemptions + Number(coupon.data.metadata?.previous_redemptions || 0) !== 20 ||
      coupon.data.applies_to?.products?.length !== 1 || coupon.data.applies_to.products[0] !== SANDBOX_PRODUCT) {
    throw new Error(`Stripe sandbox Starting Lineup coupon validation failed (HTTP ${coupon.status}; name ${coupon.data.name || 'missing'}; cap ${coupon.data.max_redemptions ?? 'missing'}; previous ${coupon.data.metadata?.previous_redemptions ?? 'missing'}; products ${JSON.stringify(coupon.data.applies_to || null)}; detail ${String(coupon.data?.error?.message || '').slice(0, 200)}).`);
  }
  // Stop the old unrestricted coupon from discounting Captain through manual codes.
  const old = await stripe(`coupons/${LEGACY_FOUNDING_COUPON}`);
  if (old.ok && !old.data.deleted) {
    const retired = await stripe(`coupons/${LEGACY_FOUNDING_COUPON}`, undefined, 'DELETE');
    if (!retired.ok) throw new Error('Stripe sandbox old coupon retirement failed.');
  }
  console.log('Stripe sandbox: Captain +$7/month or +$84/year; THE STARTING LINEUP discounts base membership only.');
}
