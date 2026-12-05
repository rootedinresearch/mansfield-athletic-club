// Referral program routes, mounted by lib/account-api.mjs under /api/account?action=...
//   referrals              member: their 10 codes, progress and reward (creates the codes on first view)
//   admin-referrals        owner: every member's progress, recent redemptions, rewards
//   admin-referral-retry   owner: try a failed credit again
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { ownerSession } from './admin-api.mjs';
import { ensureReferralCodes, issueReward, CODES_PER_MEMBER, REWARD_CENTS } from './referrals.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const ACTIVE = ['active', 'trialing'];

async function memberView(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const sql = sqlc();
  const m = (await sql`SELECT qualified, subscription_status FROM roster_signups WHERE id = ${me.member_id}`)[0] || {};
  const active = m.qualified === true && ACTIVE.includes(m.subscription_status || 'active');
  if (active) { try { await ensureReferralCodes(sql, me.member_id); } catch { console.error('Referral codes failed'); } }
  const codes = await sql`SELECT code, redeemed_at FROM referral_codes WHERE member_id = ${me.member_id} AND stripe_promotion_code_id IS NOT NULL ORDER BY id`;
  const reward = (await sql`SELECT status, amount_cents, credited_at FROM referral_rewards WHERE member_id = ${me.member_id}`)[0] || null;
  const origin = new URL(request.url).origin;
  return reply({ status: 'ok', active, perMember: CODES_PER_MEMBER, rewardCents: REWARD_CENTS, origin,
    redeemed: codes.filter(c => c.redeemed_at).length,
    codes: codes.map(c => ({ code: c.code, redeemedAt: c.redeemed_at || null })),
    reward: reward ? { status: reward.status, cents: reward.amount_cents, creditedAt: reward.credited_at } : null });
}

async function adminView(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const members = await sql`SELECT r.id, r.full_name, r.email, count(c.id)::int AS codes,
      count(c.redeemed_at)::int AS redeemed, w.status AS reward_status, w.amount_cents, w.credited_at, w.error
    FROM roster_signups r JOIN referral_codes c ON c.member_id = r.id
    LEFT JOIN referral_rewards w ON w.member_id = r.id
    WHERE r.environment = 'production'
    GROUP BY r.id, w.status, w.amount_cents, w.credited_at, w.error
    ORDER BY count(c.redeemed_at) DESC, r.id`;
  const recent = await sql`SELECT c.code, c.redeemed_at, a.full_name AS referrer, a.email AS referrer_email, f.full_name AS friend, f.email AS friend_email
    FROM referral_codes c JOIN roster_signups a ON a.id = c.member_id LEFT JOIN roster_signups f ON f.id = c.redeemed_signup_id
    WHERE c.redeemed_at IS NOT NULL AND a.environment = 'production' ORDER BY c.redeemed_at DESC LIMIT 100`;
  const arrivals = (await sql`SELECT count(*)::int AS n FROM roster_signups WHERE referred_by_code IS NOT NULL AND environment = 'production'`)[0].n;
  const credited = members.filter(m => m.reward_status === 'credited');
  return reply({ status: 'ok', perMember: CODES_PER_MEMBER,
    summary: { members: members.length, redeemed: members.reduce((n, m) => n + m.redeemed, 0), arrivals,
      credited: credited.length, creditedCents: credited.reduce((n, m) => n + (m.amount_cents || 0), 0),
      failed: members.filter(m => m.reward_status === 'failed').length },
    members: members.map(m => ({ id: m.id, name: m.full_name, email: m.email, codes: m.codes, redeemed: m.redeemed,
      reward: m.reward_status || null, creditedAt: m.credited_at || null, error: m.error || null })),
    recent: recent.map(r => ({ code: r.code, at: r.redeemed_at, referrer: r.referrer, referrerEmail: r.referrer_email, friend: r.friend || '', friendEmail: r.friend_email || '' })) });
}

async function adminRetry(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number((await readBody(request)).memberId);
  if (!Number.isInteger(id) || id < 1) return reply({ status: 'error', message: 'Pick a member.' }, 400);
  const full = (await sql`SELECT count(*) FILTER (WHERE redeemed_at IS NOT NULL)::int AS n FROM referral_codes WHERE member_id = ${id}`)[0];
  if (full.n < CODES_PER_MEMBER) return reply({ status: 'error', message: 'That member has not redeemed all codes yet.' }, 409);
  const r = await issueReward(sql, id);
  return reply({ status: r.status === 'credited' ? 'ok' : 'error', reward: r.status, message: r.error || undefined }, r.status === 'credited' ? 200 : 502);
}

export const referralRoutes = {
  referrals: ['GET', memberView],
  'admin-referrals': ['GET', adminView],
  'admin-referral-retry': ['POST', adminRetry],
};
