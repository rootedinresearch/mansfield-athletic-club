// Public sandbox IDs supplied by the owner. Never reuse sandbox prices in live mode.
export const SANDBOX_PRODUCT = 'prod_Vj7lUNf6ECDjzr';
export const SANDBOX_MONTHLY_PRICE = 'price_1UhfVdGixHxSNN9BsoEUPGY2';
export const SANDBOX_ANNUAL_PRICE = 'price_1UhfY5GixHxSNN9BCLhrYxcL';
export const SANDBOX_FOUNDING_COUPON = 'mac_monthly_founders_20_v1';

export function membershipConfig(env) {
  const sandbox = /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || '');
  return {
    monthly: env.STRIPE_MONTHLY_PRICE_ID || env.STRIPE_PRICE_ID || (sandbox ? SANDBOX_MONTHLY_PRICE : ''),
    annual: env.STRIPE_ANNUAL_PRICE_ID || (sandbox ? SANDBOX_ANNUAL_PRICE : ''),
    coupon: env.STRIPE_FOUNDING_COUPON_ID ?? (sandbox ? SANDBOX_FOUNDING_COUPON : ''),
  };
}
