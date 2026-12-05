// Public sandbox IDs supplied by the owner. Never reuse sandbox prices in live mode.
export const SANDBOX_PRODUCT = 'prod_Vj7lUNf6ECDjzr';
export const SANDBOX_MONTHLY_PRICE = 'price_1UhfVdGixHxSNN9BsoEUPGY2';
export const SANDBOX_ANNUAL_PRICE = 'price_1UhfY5GixHxSNN9BCLhrYxcL';
export const LEGACY_FOUNDING_COUPON = 'mac_monthly_founders_20_v1';
export const SANDBOX_FOUNDING_COUPON = 'mac_starting_lineup_monthly_v2';
export const SANDBOX_REFERRAL_COUPON = 'mac_referral_first_month_v1';

// Live Stripe catalog for account acct_1UhgxU2d7IaqsvTi (Mansfield Athletic Club). IDs are not secrets.
export const LIVE_MEMBERSHIP_PRODUCT = 'mac_membership_live_v1';
export const LIVE_CAPTAIN_PRODUCT = 'mac_captain_live_v1';
export const LIVE_MONTHLY_PRICE = 'price_1UhhaK2d7IaqsvTiw7GOpLJb';
export const LIVE_ANNUAL_PRICE = 'price_1UhhaK2d7IaqsvTiiO0WlxQs';
export const LIVE_CAPTAIN_MONTHLY_LOOKUP = 'mac_captain_monthly_live_v1';
export const LIVE_CAPTAIN_ANNUAL_LOOKUP = 'mac_captain_annual_live_v1';
export const LIVE_FOUNDING_COUPON = 'mac_starting_lineup_live_v1';
export const LIVE_REFERRAL_COUPON = 'mac_referral_first_month_live_v1';

const isLiveKey = k => /^(sk|rk)_live_/.test(k || '');

// Real charges require ALL of: Production deployment, LIVE_PAYMENTS_ENABLED=1 (the owner's
// explicit go-live switch), and a live key in LIVE_STRIPE_SECRET_KEY (or STRIPE_SECRET_KEY).
// Preview, and Production without the switch, never use a live key; they stay on sandbox.
export function liveEnabled(env) {
  return env.VERCEL_ENV === 'production' && env.LIVE_PAYMENTS_ENABLED === '1';
}

export function stripeSecretKey(env) {
  if (liveEnabled(env) && isLiveKey(env.LIVE_STRIPE_SECRET_KEY)) return env.LIVE_STRIPE_SECRET_KEY;
  const key = env.STRIPE_SECRET_KEY || '';
  if (isLiveKey(key) && !liveEnabled(env)) return '';
  return key;
}

export function isLiveMode(env) {
  return isLiveKey(stripeSecretKey(env));
}

export function membershipConfig(env) {
  if (isLiveMode(env)) {
    // Live mode ignores price/coupon env overrides so sandbox IDs can never leak into live charges.
    return {
      monthly: LIVE_MONTHLY_PRICE,
      annual: LIVE_ANNUAL_PRICE,
      captainMonthly: LIVE_CAPTAIN_MONTHLY_LOOKUP,
      captainAnnual: LIVE_CAPTAIN_ANNUAL_LOOKUP,
      coupon: LIVE_FOUNDING_COUPON,
      referralCoupon: LIVE_REFERRAL_COUPON,
    };
  }
  const sandbox = /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '');
  return {
    monthly: env.STRIPE_MONTHLY_PRICE_ID || env.STRIPE_PRICE_ID || (sandbox ? SANDBOX_MONTHLY_PRICE : ''),
    annual: env.STRIPE_ANNUAL_PRICE_ID || (sandbox ? SANDBOX_ANNUAL_PRICE : ''),
    captainMonthly: env.STRIPE_CAPTAIN_MONTHLY_LOOKUP || (sandbox ? 'mac_captain_monthly_v1' : ''),
    captainAnnual: env.STRIPE_CAPTAIN_ANNUAL_LOOKUP || (sandbox ? 'mac_captain_annual_v1' : ''),
    coupon: env.STRIPE_FOUNDING_COUPON_ID ?? (sandbox ? SANDBOX_FOUNDING_COUPON : ''),
    referralCoupon: sandbox ? SANDBOX_REFERRAL_COUPON : '',
  };
}
