import { randomInt } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { membershipConfig, isLiveMode, LIVE_MEMBERSHIP_PRODUCT } from './membership-plans.mjs';
import { stripe } from './stripe-checkout.mjs';

// Referral program.
//   Every paying member gets ONE code that 10 friends can use: a free 1-month trial for the friend.
//   While a city's first-20 starting-lineup free months last, referral friends use those (so they count toward the
//   20); after that the member's 10 free months are still honored. A use counts when the friend's payment
//   completes. At 10 uses the member gets 3 months ($7.99 x 3 = $23.97) as a Stripe account credit.
export const CODES_PER_MEMBER = 10; // uses per code
export const FIRST_MONTH_CENTS = 799;
export const REWARD_CENTS = 3 * 799;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const CODE_RE = /^MAC-[A-HJ-NP-Z2-9]{6}$/;

export function makeCode() {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `MAC-${s}`;
}

// Returns a well-formed upper-case code, or '' for anything else (never trust a query string).
export function cleanRef(raw) {
  const v = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return CODE_RE.test(v) ? v : '';
}

const short = e => String(e?.message || e || 'error').slice(0, 200);

// Two Stripe coupons back every member's code:
//   1. the city's starting-lineup coupon (100% off the first month, max 20 redemptions). Referral friends use it
//      while it lasts, so referrals count toward the city's first 20 free months;
//   2. an uncapped referral coupon ($7.99 off once, base membership only). Used once the 20 are gone, so every
//      member's 10 free months are honored even when the roster is full.
export async function openCoupon(env = process.env, fetchImpl = fetch) {
  const id = membershipConfig(env).coupon;
  if (!id) return null;
  const got = await stripe(`coupons/${encodeURIComponent(id)}`, {}, env, fetchImpl);
  if (!got.ok || got.body.valid === false) return null;
  const max = got.body.max_redemptions;
  if (Number.isFinite(max) && Number(got.body.times_redeemed) >= max) return null;
  return id;
}

// Created on first use, so there is nothing to set up by hand in Stripe.
export async function ensureReferralCoupon(env = process.env, fetchImpl = fetch) {
  const id = membershipConfig(env).referralCoupon;
  if (!id) return null;
  const got = await stripe(`coupons/${encodeURIComponent(id)}`, {}, env, fetchImpl);
  if (got.ok) return got.body.valid === false ? null : id;
  let product = isLiveMode(env) ? LIVE_MEMBERSHIP_PRODUCT : '';
  if (!product) {
    const price = await stripe(`prices/${encodeURIComponent(membershipConfig(env).monthly)}`, {}, env, fetchImpl);
    product = typeof price.body.product === 'string' ? price.body.product : price.body.product?.id;
  }
  if (!product) return null;
  const made = await stripe('coupons', { method: 'POST', params: { id, name: 'Referral: free 1-month trial', amount_off: String(FIRST_MONTH_CENTS), currency: 'usd',
    duration: 'once', 'applies_to[products][0]': product } }, env, fetchImpl);
  return made.ok ? id : null;
}

// Stripe renamed the coupon parameter on promotion codes; try the current shape, then the older one.
async function createPromotionCode(couponId, code, memberId, env, fetchImpl) {
  const common = { code, max_redemptions: String(CODES_PER_MEMBER), 'restrictions[first_time_transaction]': 'true', 'metadata[referrer_member_id]': String(memberId) };
  let r = await stripe('promotion_codes', { method: 'POST', params: { ...common, 'promotion[type]': 'coupon', 'promotion[coupon]': couponId } }, env, fetchImpl);
  if (!r.ok) r = await stripe('promotion_codes', { method: 'POST', params: { ...common, coupon: couponId } }, env, fetchImpl);
  return r.ok ? r.body.id : null;
}

// Idempotent: each paying member has ONE code (MAC-XXXXXX), shareable up to 10 times. Returns the row.
export async function ensureReferralCode(sql, memberId, env = process.env, fetchImpl = fetch) {
  let row = (await sql`SELECT id, code, stripe_promotion_code_id, stripe_fallback_promotion_id FROM referral_codes WHERE member_id = ${memberId} ORDER BY id LIMIT 1`)[0];
  if (row?.stripe_fallback_promotion_id) return row;
  if (!row) {
    for (let guard = 0; !row && guard < 5; guard++) {
      const ins = await sql`INSERT INTO referral_codes (member_id, code) VALUES (${memberId}, ${makeCode()}) ON CONFLICT DO NOTHING RETURNING id, code, stripe_promotion_code_id, stripe_fallback_promotion_id`;
      row = ins[0] || (await sql`SELECT id, code, stripe_promotion_code_id, stripe_fallback_promotion_id FROM referral_codes WHERE member_id = ${memberId} LIMIT 1`)[0];
    }
  }
  if (!row) return null;
  if (!row.stripe_promotion_code_id) { // starting-lineup backed; skipped when the city's 20 are already gone
    const lineup = await openCoupon(env, fetchImpl);
    const promo = lineup ? await createPromotionCode(lineup, row.code, memberId, env, fetchImpl).catch(() => null) : null;
    if (promo) { await sql`UPDATE referral_codes SET stripe_promotion_code_id = ${promo} WHERE id = ${row.id}`; row = { ...row, stripe_promotion_code_id: promo }; }
  }
  const referralCoupon = await ensureReferralCoupon(env, fetchImpl);
  const fallback = referralCoupon ? await createPromotionCode(referralCoupon, `${row.code}-F`, memberId, env, fetchImpl).catch(() => null) : null;
  if (fallback) { await sql`UPDATE referral_codes SET stripe_fallback_promotion_id = ${fallback} WHERE id = ${row.id}`; row = { ...row, stripe_fallback_promotion_id: fallback }; }
  return row;
}

// The promotion a friend's checkout should use, or null (no code, unknown, 10 already used, or it is their own).
export async function referralFor(sql, signupId) {
  const rows = await sql`SELECT c.code, c.stripe_promotion_code_id AS promo, c.stripe_fallback_promotion_id AS fallback FROM roster_signups s
    JOIN referral_codes c ON c.code = s.referred_by_code
    WHERE s.id = ${signupId} AND c.member_id <> s.id AND (c.stripe_promotion_code_id IS NOT NULL OR c.stripe_fallback_promotion_id IS NOT NULL)
      AND (SELECT count(*) FROM referral_redemptions r WHERE r.code_id = c.id) < ${CODES_PER_MEMBER}`;
  return rows[0] ? { code: rows[0].code, promotionId: rows[0].promo, fallbackId: rows[0].fallback, perMember: CODES_PER_MEMBER } : null;
}

// Called when a friend's payment completes. Safe to repeat: one redemption per friend, at most 10 per code.
export async function recordReferralRedemption(sql, session, signupId, env = process.env, fetchImpl = fetch) {
  const code = (await sql`SELECT c.id, c.member_id FROM roster_signups s JOIN referral_codes c ON c.code = s.referred_by_code
    WHERE s.id = ${signupId} AND c.member_id <> s.id`)[0];
  if (!code) return null;
  const ins = await sql`INSERT INTO referral_redemptions (code_id, signup_id, session_id) VALUES (${code.id}, ${signupId}, ${session?.id || null})
    ON CONFLICT (signup_id) DO NOTHING RETURNING id`;
  if (!ins[0]) return null;
  const n = (await sql`SELECT count(*)::int AS n FROM referral_redemptions WHERE code_id = ${code.id}`)[0].n;
  if (n > CODES_PER_MEMBER) { await sql`DELETE FROM referral_redemptions WHERE id = ${ins[0].id}`; return null; } // an 11th use never counts
  if (n === CODES_PER_MEMBER) await issueReward(sql, code.member_id, env, fetchImpl);
  return { memberId: code.member_id, redeemed: n };
}

// One reward per member, ever. Claimed in the database first, then credited in Stripe with an idempotency key,
// so a retry (webhook replay, admin button) can never credit twice.
export async function issueReward(sql, memberId, env = process.env, fetchImpl = fetch) {
  await sql`INSERT INTO referral_rewards (member_id, amount_cents, status) VALUES (${memberId}, ${REWARD_CENTS}, 'pending') ON CONFLICT (member_id) DO NOTHING`;
  const claim = await sql`UPDATE referral_rewards SET status = 'pending', error = NULL WHERE member_id = ${memberId} AND status IN ('pending', 'failed') RETURNING id`;
  if (!claim[0]) return { status: 'credited' };
  try {
    const m = (await sql`SELECT stripe_customer_id FROM roster_signups WHERE id = ${memberId}`)[0];
    if (!m?.stripe_customer_id) throw new Error('No Stripe customer on this member');
    const r = await stripe(`customers/${encodeURIComponent(m.stripe_customer_id)}/balance_transactions`, { method: 'POST',
      headers: { 'Idempotency-Key': `mac-referral-reward-${memberId}` },
      params: { amount: String(-REWARD_CENTS), currency: 'usd', description: 'Referral reward: 10 friends joined, 3 months free', 'metadata[referral_reward]': String(memberId) } }, env, fetchImpl);
    if (!r.ok) throw new Error(r.body?.error?.message || 'Stripe refused the credit');
    await sql`UPDATE referral_rewards SET status = 'credited', credited_at = now(), stripe_txn_id = ${r.body.id || null} WHERE member_id = ${memberId}`;
    return { status: 'credited' };
  } catch (e) {
    await sql`UPDATE referral_rewards SET status = 'failed', error = ${short(e)} WHERE member_id = ${memberId}`;
    return { status: 'failed', error: short(e) };
  }
}

export const sqlc = () => neon(process.env.DATABASE_URL);
