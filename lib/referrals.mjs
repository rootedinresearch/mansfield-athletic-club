import { randomInt } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { membershipConfig, isLiveMode, LIVE_MEMBERSHIP_PRODUCT } from './membership-plans.mjs';
import { stripe } from './stripe-checkout.mjs';

// Referral program.
//   Every paying member gets 10 single-use codes (Stripe promotion codes, first month free for the friend).
//   A code counts as redeemed when the friend's payment completes. When all 10 are redeemed the member gets
//   3 months of membership ($7.99 x 3 = $23.97) as a credit on their Stripe customer balance.
export const CODES_PER_MEMBER = 10;
export const REWARD_CENTS = 3 * 799;
export const FIRST_MONTH_CENTS = 799;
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

// One reusable coupon: $7.99 off once, base membership only (Captain add-on is still charged).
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
  const made = await stripe('coupons', { method: 'POST', params: {
    id, name: 'Referral: first month free', amount_off: String(FIRST_MONTH_CENTS), currency: 'usd', duration: 'once',
    'applies_to[products][0]': product } }, env, fetchImpl);
  return made.ok ? id : null;
}

// Stripe renamed the coupon parameter on promotion codes; try the current shape, then the older one.
async function createPromotionCode(couponId, code, memberId, env, fetchImpl) {
  const common = { code, max_redemptions: '1', 'restrictions[first_time_transaction]': 'true', 'metadata[referrer_member_id]': String(memberId) };
  let r = await stripe('promotion_codes', { method: 'POST', params: { ...common, 'promotion[type]': 'coupon', 'promotion[coupon]': couponId } }, env, fetchImpl);
  if (!r.ok) r = await stripe('promotion_codes', { method: 'POST', params: { ...common, coupon: couponId } }, env, fetchImpl);
  return r.ok ? r.body.id : null;
}

// Idempotent: tops a paying member up to 10 codes and finishes any row whose Stripe code failed earlier.
export async function ensureReferralCodes(sql, memberId, env = process.env, fetchImpl = fetch) {
  const have = await sql`SELECT id, code, stripe_promotion_code_id FROM referral_codes WHERE member_id = ${memberId} ORDER BY id`;
  const coupon = have.length < CODES_PER_MEMBER || have.some(r => !r.stripe_promotion_code_id) ? await ensureReferralCoupon(env, fetchImpl) : null;
  if (!coupon) return have.length;
  for (const row of have.filter(r => !r.stripe_promotion_code_id)) {
    const promo = await createPromotionCode(coupon, row.code, memberId, env, fetchImpl).catch(() => null);
    if (promo) await sql`UPDATE referral_codes SET stripe_promotion_code_id = ${promo} WHERE id = ${row.id}`;
  }
  let count = have.length;
  for (let guard = 0; count < CODES_PER_MEMBER && guard < CODES_PER_MEMBER * 2; guard++) {
    const code = makeCode();
    const ins = await sql`INSERT INTO referral_codes (member_id, code) VALUES (${memberId}, ${code}) ON CONFLICT (code) DO NOTHING RETURNING id`;
    if (!ins[0]) continue;
    const total = (await sql`SELECT count(*)::int AS n FROM referral_codes WHERE member_id = ${memberId}`)[0].n;
    if (total > CODES_PER_MEMBER) { await sql`DELETE FROM referral_codes WHERE id = ${ins[0].id}`; break; } // lost a race with a parallel request
    const promo = await createPromotionCode(coupon, code, memberId, env, fetchImpl).catch(() => null);
    if (promo) await sql`UPDATE referral_codes SET stripe_promotion_code_id = ${promo} WHERE id = ${ins[0].id}`;
    count = total;
  }
  return count;
}

// The promotion a friend's checkout should use, or null (no code, unknown, already redeemed, or it is their own).
export async function referralFor(sql, signupId) {
  const rows = await sql`SELECT c.code, c.stripe_promotion_code_id AS promo FROM roster_signups s
    JOIN referral_codes c ON c.code = s.referred_by_code
    WHERE s.id = ${signupId} AND c.redeemed_at IS NULL AND c.member_id <> s.id AND c.stripe_promotion_code_id IS NOT NULL`;
  return rows[0] ? { code: rows[0].code, promotionId: rows[0].promo } : null;
}

// Called when a friend's payment completes. Safe to repeat: the code is claimed once.
export async function recordReferralRedemption(sql, session, signupId, env = process.env, fetchImpl = fetch) {
  const claim = await sql`UPDATE referral_codes c SET redeemed_at = now(), redeemed_signup_id = ${signupId}, redeemed_session_id = ${session?.id || null}
    FROM roster_signups s
    WHERE s.id = ${signupId} AND c.code = s.referred_by_code AND c.redeemed_at IS NULL AND c.member_id <> s.id
    RETURNING c.member_id`;
  if (!claim[0]) return null;
  const memberId = claim[0].member_id;
  const n = (await sql`SELECT count(*)::int AS n FROM referral_codes WHERE member_id = ${memberId} AND redeemed_at IS NOT NULL`)[0].n;
  if (n >= CODES_PER_MEMBER) await issueReward(sql, memberId, env, fetchImpl);
  return { memberId, redeemed: n };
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
