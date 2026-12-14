import { membershipConfig, stripeSecretKey, isLiveMode, LIVE_MEMBERSHIP_PRODUCT, LIVE_CAPTAIN_PRODUCT } from './membership-plans.mjs';
import { createHmac, timingSafeEqual } from 'node:crypto';

// Stripe Checkout for membership. No SDK; keys come from env only.
//   STRIPE_SECRET_KEY          sk_test_... (sandbox) on Preview and Production until go-live
//   LIVE_STRIPE_SECRET_KEY     sk_live_... Production only. Used ONLY when VERCEL_ENV=production AND
//                              LIVE_PAYMENTS_ENABLED=1 (the owner's explicit go-live switch). See lib/membership-plans.mjs.
//   STRIPE_PRICE_ID            price_... recurring monthly membership price
//   STRIPE_FOUNDING_COUPON_ID  coupon: percent_off=100, duration=once, max_redemptions=20
//   STRIPE_WEBHOOK_SECRET      whsec_... for /api/stripe-webhook (checkout.session.completed)
//   FOUNDING_MODE              'auto' (default): auto-apply STRIPE_FOUNDING_COUPON_ID; once it's
//                              exhausted/unset, Checkout shows Stripe's "Add promotion code" field.
//                              'code': never auto-apply; members type a promotion code (e.g. FOUNDING20).
// Stripe can't combine discounts[] with allow_promotion_codes, so the promo field only shows
// when the founding coupon is NOT auto-applied.
// Stripe enforces max_redemptions=20 at payment time, so exactly the first 20 paying
// members get month one free; abandoned checkouts don't burn a slot. Once the coupon
// is used up (or expired), checkout falls back to the normal price automatically.
export function checkoutConfigured(env = process.env) {
  return Boolean(stripeSecretKey(env) && membershipConfig(env).monthly && membershipConfig(env).annual);
}

export async function stripe(path, { method = 'GET', params, headers } = {}, env, fetchImpl) {
  const response = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${stripeSecretKey(env)}`, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: params ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, body };
}

// A promotion code the customer typed on our page, or null. { id, code, free (100% off), percentOff, amountOff }.
export async function lookupPromotion(code, env = process.env, fetchImpl = fetch) {
  const c = String(code || '').trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(c)) return null;
  const r = await stripe(`promotion_codes?${new URLSearchParams({ code: c, active: 'true', limit: '1' })}`, {}, env, fetchImpl);
  const p = r.body?.data?.[0];
  if (!r.ok || !p || p.active !== true) return null;
  if (p.max_redemptions && p.times_redeemed >= p.max_redemptions) return null;
  if (p.expires_at && p.expires_at * 1000 < Date.now()) return null;
  const raw = p.coupon || p.promotion?.coupon;
  const couponId = typeof raw === 'string' ? raw : raw?.id;
  if (!couponId) return null;
  const co = await stripe(`coupons/${encodeURIComponent(couponId)}?expand[]=applies_to`, {}, env, fetchImpl);
  if (!co.ok || co.body.valid !== true) return null;
  const products = Array.isArray(co.body.applies_to?.products) && co.body.applies_to.products.length ? co.body.applies_to.products : null; // null = every product
  const free = co.body.percent_off === 100;
  let coversCaptain = !products;
  if (products && free) {
    const captain = isLiveMode(env) ? LIVE_CAPTAIN_PRODUCT : await captainProductId(env, fetchImpl);
    coversCaptain = Boolean(captain) && products.includes(captain);
  }
  return { id: p.id, code: p.code, free, percentOff: co.body.percent_off ?? null, amountOff: co.body.amount_off ?? null, appliesTo: products, coversCaptain };
}

async function captainProductId(env, fetchImpl) {
  const key = membershipConfig(env).captainMonthly;
  if (!key) return null;
  const r = await stripe(`prices?${new URLSearchParams({ 'lookup_keys[]': key })}`, {}, env, fetchImpl);
  const prod = r.body?.data?.[0]?.product;
  return typeof prod === 'string' ? prod : prod?.id || null;
}

// A promised offer that Stripe will not honor. The signup page shows .message instead of sending the person to a full-price checkout.
export class OfferError extends Error {
  constructor(message) { super(message); this.name = 'OfferError'; this.offer = true; }
}

// Checkout accepts ONE discount per session (Stripe: "Array discounts exceeded maximum 1 allowed elements"), so an
// offer that also covers Club Captain must come from one coupon that applies to both products. Created on first use.
export const REFERRAL_BOTH_COUPON = 'mac_referral_free_month_both_v1';
export const FOUNDING_BOTH_COUPON = 'mac_founding_free_month_both_v1';
export async function ensureBothCoupon(id, baseProduct, captainProduct, extra = {}, env = process.env, fetchImpl = fetch) {
  const got = await stripe(`coupons/${encodeURIComponent(id)}?expand[]=applies_to`, {}, env, fetchImpl);
  if (got.ok) {
    const covers = got.body.applies_to?.products || [];
    return got.body.valid !== false && got.body.percent_off === 100 && covers.includes(baseProduct) && covers.includes(captainProduct) ? got.body : null;
  }
  const made = await stripe('coupons', { method: 'POST', params: { id, name: 'Free month: membership + Captain', percent_off: '100', duration: 'once',
    'applies_to[products][0]': baseProduct, 'applies_to[products][1]': captainProduct, ...extra } }, env, fetchImpl);
  return made.ok ? made.body : null;
}

// A member's referral code, in variants whose coupon covers Club Captain too. Same limits as the base code (first-time
// customers, one member's 10 uses); the database still enforces the 10 in referralFor(). Like the base code it tries the
// Starting Lineup first (its 20 spots are shared with every other free month) and falls back to the uncapped referral coupon,
// so a member's 10 are honored even after the 20 are gone. `lineup` is { max, used } while the Starting Lineup has room, else null.
async function ensureReferralPromo(code, couponId, referral, env, fetchImpl) {
  const found = await stripe(`promotion_codes?${new URLSearchParams({ code, limit: '1' })}`, {}, env, fetchImpl);
  const existing = found.body?.data?.[0];
  if (found.ok && existing?.active) return existing.id;
  const common = { code, max_redemptions: String(referral.perMember || 10), 'restrictions[first_time_transaction]': 'true', 'metadata[referral_code]': referral.code };
  let r = await stripe('promotion_codes', { method: 'POST', params: { ...common, 'promotion[type]': 'coupon', 'promotion[coupon]': couponId } }, env, fetchImpl);
  if (!r.ok) r = await stripe('promotion_codes', { method: 'POST', params: { ...common, coupon: couponId } }, env, fetchImpl);
  return r.ok ? r.body.id : null;
}
export async function captainReferralPromotions(referral, baseProduct, captainProduct, lineup = null, env = process.env, fetchImpl = fetch) {
  const ids = [];
  if (lineup) {
    const c = await ensureBothCoupon(FOUNDING_BOTH_COUPON, baseProduct, captainProduct, lineup.max ? { max_redemptions: String(lineup.max) } : {}, env, fetchImpl);
    if (c && c.valid !== false && (!lineup.max || lineup.used + Number(c.times_redeemed || 0) < lineup.max)) {
      const id = await ensureReferralPromo(`${referral.code}-C`, c.id, referral, env, fetchImpl);
      if (id) ids.push(id);
    }
  }
  const fallback = await ensureBothCoupon(REFERRAL_BOTH_COUPON, baseProduct, captainProduct, {}, env, fetchImpl);
  if (fallback) {
    const id = await ensureReferralPromo(`${referral.code}-CF`, fallback.id, referral, env, fetchImpl);
    if (id) ids.push(id);
  }
  return ids;
}

// Free-trial length in days for the default monthly checkout. TRIAL_DAYS env: unset = 30, 0 = off, 1 to 90 = that many days.
export function trialLength(env = process.env) {
  const raw = env.TRIAL_DAYS;
  if (raw === undefined || raw === null || String(raw).trim() === '') return 30;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 90 ? n : 30;
}

export async function createCheckout({ signup, origin, billingPeriod = 'monthly', clubCaptain = false, referral = null, promo = null }, env = process.env, fetchImpl = fetch) {
  if (!['monthly', 'annual'].includes(billingPeriod)) throw new Error('Invalid billing period');
  const plans = membershipConfig(env);
  const priceId = plans[billingPeriod];
  if (!priceId) throw new Error('Price not configured');
  const live = isLiveMode(env);
  if (live) {
    // Defense in depth: confirm the chosen price is a real live-mode price on the live membership product.
    const p = await stripe(`prices/${encodeURIComponent(priceId)}`, {}, env, fetchImpl);
    const product = typeof p.body.product === 'string' ? p.body.product : p.body.product?.id;
    if (!p.ok || p.body.livemode !== true || !p.body.active || p.body.currency !== 'usd' ||
        p.body.unit_amount !== (billingPeriod === 'annual' ? 7999 : 799) ||
        p.body.recurring?.interval !== (billingPeriod === 'annual' ? 'year' : 'month') || product !== LIVE_MEMBERSHIP_PRODUCT) {
      throw new Error('Live membership price invalid');
    }
  }
  const base = {
    mode: 'subscription',
    payment_method_collection: 'always',
    'line_items[0][price]': priceId,
    'metadata[billing_period]': billingPeriod,
    'subscription_data[metadata][billing_period]': billingPeriod,
    'line_items[0][quantity]': '1',
    customer_email: signup.email,
    client_reference_id: String(signup.id),
    'metadata[roster_signup_id]': String(signup.id),
    'subscription_data[metadata][roster_signup_id]': String(signup.id),
    success_url: `${origin}/join?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/join?checkout=cancel`,
  };
  let captainProduct = null;
  if (clubCaptain) {
    const lookup = billingPeriod === 'annual' ? plans.captainAnnual : plans.captainMonthly;
    if (!lookup) throw new Error('Captain not configured');
    const query = new URLSearchParams({ 'lookup_keys[]': lookup });
    const prices = await stripe(`prices?${query}`, {}, env, fetchImpl);
    const price = prices.body.data?.[0];
    if (live && (price?.livemode !== true || price?.product !== LIVE_CAPTAIN_PRODUCT)) throw new Error('Live Captain price invalid');
    if (!prices.ok || !price?.active || price.currency !== 'usd' || price.unit_amount !== (billingPeriod === 'annual' ? 8400 : 700) || price.recurring?.interval !== (billingPeriod === 'annual' ? 'year' : 'month')) throw new Error('Captain price invalid');
    captainProduct = typeof price.product === 'string' ? price.product : price.product?.id;
    base['line_items[1][price]'] = price.id;
    base['line_items[1][quantity]'] = '1';
  }
  base['metadata[club_captain]'] = String(clubCaptain);
  base['subscription_data[metadata][club_captain]'] = String(clubCaptain);
  // ---- Discounts. Stripe allows ONE discount per Checkout Session, so exactly one is ever sent. ----
  const monthly = billingPeriod === 'monthly';
  const both = clubCaptain && monthly && Boolean(captainProduct); // an offer must cover membership AND Club Captain
  let baseProduct = live ? LIVE_MEMBERSHIP_PRODUCT : null;
  if (both && !baseProduct) {
    const bp = await stripe(`prices/${encodeURIComponent(priceId)}`, {}, env, fetchImpl);
    baseProduct = typeof bp.body.product === 'string' ? bp.body.product : bp.body.product?.id || null;
  }
  const open = async (params, extra) => {
    const r = await stripe('checkout/sessions', { method: 'POST', params }, env, fetchImpl);
    if (!r.ok) { console.error('Stripe rejected the checkout session:', r.body?.error?.code || 'unknown'); return null; }
    return { id: r.body.id, url: r.body.url, foundingFreeMonth: false, ...extra };
  };
  const cannot = what => new OfferError(`We could not apply ${what} to your checkout, so we did not send you to a full-price payment page. Please try again, or remove the code to continue without it.`);

  // 1. A code typed on our page. It is the discount; if Stripe will not take it, say so instead of charging full price.
  if (monthly && promo?.id) {
    if (both && promo.free && promo.coversCaptain === false) {
      throw new OfferError(`${promo.code} covers the membership only, not Club Captain. Remove Club Captain to use this code, or use a different code.`);
    }
    const typed = await open({ ...base, 'discounts[0][promotion_code]': promo.id, 'metadata[promo_code]': promo.code, 'subscription_data[metadata][promo_code]': promo.code }, { promo: true });
    if (typed) return typed;
    throw cannot(`code ${promo.code}`);
  }

  // 2. A friend on a member's referral link. With Club Captain the member's "-C" variant (coupon covers both products) is used.
  if (monthly && (referral?.promotionId || referral?.fallbackId) && referral?.code) {
    let ids = [referral.promotionId, referral.fallbackId]; // starting-lineup backed first, then the uncapped referral coupon
    if (both) {
      let lineup = null;
      if (plans.coupon) {
        const lc = await stripe(`coupons/${encodeURIComponent(plans.coupon)}`, {}, env, fetchImpl);
        const max = Number.isFinite(lc.body?.max_redemptions) ? lc.body.max_redemptions : null;
        if (lc.ok && lc.body.valid !== false && (max === null || Number(lc.body.times_redeemed || 0) < max)) lineup = { max, used: Number(lc.body.times_redeemed || 0) };
      }
      ids = baseProduct ? await captainReferralPromotions(referral, baseProduct, captainProduct, lineup, env, fetchImpl).catch(() => []) : [];
    }
    for (const id of ids.filter(Boolean)) {
      const out = await open({ ...base, 'discounts[0][promotion_code]': id, 'metadata[referral_code]': referral.code, 'subscription_data[metadata][referral_code]': referral.code }, { referral: true });
      if (out) return out;
    }
    throw cannot(`referral code ${referral.code}`);
  }

  // 3a. Free trial for everyone (monthly plan, no code). Length comes from TRIAL_DAYS (default 30; set 0 to turn it off, e.g. to
  //     go back to the capped Starting Lineup coupon). Codes and referral links above keep their own free first month, so a trial is
  //     never stacked on top of a discount. Annual plans never get a trial.
  const trialDays = trialLength(env);
  if (monthly && trialDays > 0) {
    const out = await open({ ...base, 'subscription_data[trial_period_days]': String(trialDays), 'subscription_data[metadata][free_trial_days]': String(trialDays), 'metadata[free_trial_days]': String(trialDays) }, { trialDays });
    if (out) return out;
    throw new Error('Stripe checkout failed');
  }

  // 3. The automatic Starting Lineup offer (first 20 members, no code needed). It is not promised on the page as a code,
  //    so when it is used up the person simply sees the normal price.
  const mode = (env.FOUNDING_MODE || 'auto').toLowerCase() === 'code' ? 'code' : 'auto';
  if (monthly && mode === 'auto' && plans.coupon) {
    let coupon = null;
    if (clubCaptain || live) {
      coupon = await stripe(`coupons/${encodeURIComponent(plans.coupon)}?expand[]=applies_to`, {}, env, fetchImpl);
      const basePrice = await stripe(`prices/${encodeURIComponent(priceId)}`, {}, env, fetchImpl);
      const eligible = coupon.body.applies_to?.products;
      if (!coupon.ok || !basePrice.ok || eligible?.length !== 1 || eligible[0] !== basePrice.body.product ||
          (live && (coupon.body.livemode !== true || coupon.body.percent_off !== 100 || coupon.body.duration !== 'once'))) {
        throw new Error('Founding coupon must be restricted to base membership');
      }
    }
    let discount = { 'discounts[0][coupon]': plans.coupon };
    let available = coupon ? coupon.ok && coupon.body.valid !== false : true; // sandbox without Captain: Stripe enforces the cap at payment
    if (both && available) {
      // Same 20 spots: the combined coupon is capped at the founding limit and the two counts are added together.
      const max = Number.isFinite(coupon.body.max_redemptions) ? coupon.body.max_redemptions : null;
      const combined = baseProduct ? await ensureBothCoupon(FOUNDING_BOTH_COUPON, baseProduct, captainProduct, max ? { max_redemptions: String(max) } : {}, env, fetchImpl).catch(() => null) : null;
      const used = Number(coupon.body.times_redeemed || 0) + Number(combined?.times_redeemed || 0);
      available = Boolean(combined) && combined.valid !== false && (max === null || used < max);
      if (available) discount = { 'discounts[0][coupon]': combined.id };
    }
    if (available) {
      const withCoupon = await open({ ...base, ...discount, 'subscription_data[metadata][founding_free_month]': 'true' }, { foundingFreeMonth: true });
      if (withCoupon) return withCoupon;
    }
    // Used up, expired or unavailable: normal price.
  }
  const plain = await stripe('checkout/sessions', { method: 'POST', params: { ...base, ...(billingPeriod === 'monthly' && !clubCaptain ? { allow_promotion_codes: 'true' } : {}) } }, env, fetchImpl);
  if (!plain.ok) throw new Error('Stripe checkout failed');
  return { id: plain.body.id, url: plain.body.url, foundingFreeMonth: false };
}

export async function retrieveSession(sessionId, env = process.env, fetchImpl = fetch) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId || '')) return null;
  const r = await stripe(`checkout/sessions/${sessionId}`, {}, env, fetchImpl);
  return r.ok ? r.body : null;
}

// Meta/GA4 Purchase amounts for a paid Checkout Session. Values are dollars.
//   value        = price of the first full billing period before any discount (amount_subtotal):
//                  $7.99 / $14.99 monthly, $79.99 / $163.99 annual. Never $0, so a free first month
//                  or promo code does not zero out the conversion value Meta optimizes on.
//   chargedToday = what the card was actually charged now (amount_total): $0 with the free month,
//                  $7 with Captain plus the free month. Sent as a custom parameter for reference.
// Falls back to the plan table if Stripe omits the amounts. No personal data is returned.
export function purchaseValue(session) {
  const annual = session?.metadata?.billing_period === 'annual';
  const captain = session?.metadata?.club_captain === 'true';
  const table = (annual ? 79.99 : 7.99) + (captain ? (annual ? 84 : 7) : 0);
  const sub = Number(session?.amount_subtotal);
  const total = Number(session?.amount_total);
  const value = Number.isFinite(sub) && sub > 0 ? Math.round(sub) / 100 : Math.round(table * 100) / 100;
  const chargedToday = Number.isFinite(total) && total >= 0 ? Math.round(total) / 100 : null;
  return { value, currency: 'USD', chargedToday, plan: `${annual ? 'annual' : 'monthly'}${captain ? '-captain' : ''}` };
}

// Live subscription state: a Checkout Session stays 'complete' forever, so entitlement must come from the subscription.
export async function retrieveSubscription(subscriptionId, env = process.env, fetchImpl = fetch) {
  if (!/^sub_[A-Za-z0-9_]+$/.test(subscriptionId || '')) return null;
  const r = await stripe(`subscriptions/${subscriptionId}`, {}, env, fetchImpl);
  return r.ok ? r.body : null;
}

// 'paid' covers a 100%-off first month (Stripe reports no_payment_required on a complete session).
export function sessionPaid(session) {
  return Boolean(session && session.status === 'complete' &&
    (session.payment_status === 'paid' || session.payment_status === 'no_payment_required'));
}

export function verifyWebhook(rawBody, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(',').map(kv => kv.split('=')).filter(p => p.length === 2 && p[0] === 't').map(p => [p[0], p[1]]));
  const sigs = header.split(',').filter(kv => kv.startsWith('v1=')).map(kv => kv.slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return sigs.some(sig => sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected)));
}
