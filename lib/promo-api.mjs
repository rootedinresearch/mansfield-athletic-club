// Promo code check for the join page: GET /api/account?action=promo-check&code=...
// Accepts a member referral code (MAC-XXXXXX) or a Stripe promotion code. Never reveals anything beyond valid / free-month.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { cleanRef, CODES_PER_MEMBER } from './referrals.mjs';
import { lookupPromotion } from './stripe-checkout.mjs';

const PER_HOUR = 30;
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function allowed(request, sql) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`promo|${process.env.EVENT_LINK_SECRET || ''}|${ip}`).digest('hex');
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

export async function checkPromo(sql, raw, lookup = lookupPromotion) {
  const ref = cleanRef(raw);
  if (ref) {
    const rows = await sql`SELECT 1 FROM referral_codes c WHERE c.code = ${ref}
      AND (c.stripe_promotion_code_id IS NOT NULL OR c.stripe_fallback_promotion_id IS NOT NULL)
      AND (SELECT count(*) FROM referral_redemptions r WHERE r.code_id = c.id) < ${CODES_PER_MEMBER}`;
    return rows[0] ? { valid: true, kind: 'referral', code: ref, free: true } : { valid: false };
  }
  const p = await lookup(raw);
  return p ? { valid: true, kind: 'promo', code: p.code, free: p.free, percentOff: p.percentOff, amountOff: p.amountOff } : { valid: false };
}

async function check(request) {
  const raw = (new URL(request.url).searchParams.get('code') || '').trim().slice(0, 40);
  if (!raw) return reply({ status: 'ok', valid: false });
  const sql = neon(process.env.DATABASE_URL);
  try { if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many tries. Please wait a bit.' }, 429); } catch { /* fail open */ }
  try { return reply({ status: 'ok', ...(await checkPromo(sql, raw)) }); }
  catch { return reply({ status: 'error', message: 'Could not check that code right now. You can still continue.' }, 503); }
}

export const promoRoutes = { 'promo-check': ['GET', check] };
