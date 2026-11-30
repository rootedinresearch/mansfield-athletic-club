// Stripe Checkout for membership. No SDK; keys come from env only.
//   STRIPE_SECRET_KEY        sk_test_... (preview) / sk_live_... (production, only once Greg approves)
//   STRIPE_PRICE_ID          price_... recurring monthly membership price
//   STRIPE_FOUNDING_COUPON_ID coupon: percent_off=100, duration=once, max_redemptions=20
// Stripe enforces max_redemptions=20 at payment time, so exactly the first 20 paying
// members get month one free; abandoned checkouts don't burn a slot. Once the coupon
// is used up (or expired), checkout falls back to the normal price automatically.
export function checkoutConfigured(env = process.env) {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID);
}

async function createSession(params, env, fetchImpl) {
  const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, body };
}

export async function createCheckout({ signup, origin }, env = process.env, fetchImpl = fetch) {
  const base = {
    mode: 'subscription',
    'line_items[0][price]': env.STRIPE_PRICE_ID,
    'line_items[0][quantity]': '1',
    customer_email: signup.email,
    client_reference_id: String(signup.id),
    'metadata[roster_signup_id]': String(signup.id),
    'subscription_data[metadata][roster_signup_id]': String(signup.id),
    success_url: `${origin}/?checkout=success#roster`,
    cancel_url: `${origin}/#roster`,
  };
  if (env.STRIPE_FOUNDING_COUPON_ID) {
    const withCoupon = await createSession({ ...base, 'discounts[0][coupon]': env.STRIPE_FOUNDING_COUPON_ID,
      'subscription_data[metadata][founding_free_month]': 'true' }, env, fetchImpl);
    if (withCoupon.ok) return { url: withCoupon.body.url, foundingFreeMonth: true };
    // Coupon exhausted/expired/invalid: fall through to full price.
  }
  const plain = await createSession(base, env, fetchImpl);
  if (!plain.ok) throw new Error('Stripe checkout failed');
  return { url: plain.body.url, foundingFreeMonth: false };
}
