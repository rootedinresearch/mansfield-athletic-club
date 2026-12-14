// Referral program routes, mounted by lib/account-api.mjs under /api/account?action=...
//   referrals              member: their code, progress and reward (creates the codes on first view)
//   admin-referrals        owner: every member's progress, recent redemptions, rewards
//   admin-referral-retry   owner: try a failed credit again
//   admin-referral-send    owner: email a member their code as a real HTML email with a link button
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { ownerSession } from './admin-api.mjs';
import { sendMail, siteUrl } from './mailer.mjs';
import { render, toHtml, plainText, MAX_SUBJECT, MAX_BODY } from './email-templates.mjs';
import { emailEveryMember } from './referral-email.mjs';
import { ensureReferralCode, issueReward, CODES_PER_MEMBER, REWARD_CENTS } from './referrals.mjs';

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
  let row = null;
  if (active) { try { row = await ensureReferralCode(sql, me.member_id); } catch { console.error('Referral code failed'); } }
  else row = (await sql`SELECT id, code, stripe_promotion_code_id, stripe_fallback_promotion_id FROM referral_codes WHERE member_id = ${me.member_id} LIMIT 1`)[0] || null;
  const uses = row ? await sql`SELECT redeemed_at FROM referral_redemptions WHERE code_id = ${row.id} ORDER BY id` : [];
  const reward = (await sql`SELECT status, amount_cents, credited_at FROM referral_rewards WHERE member_id = ${me.member_id}`)[0] || null;
  return reply({ status: 'ok', active, perMember: CODES_PER_MEMBER, rewardCents: REWARD_CENTS, origin: new URL(request.url).origin,
    code: row && (row.stripe_promotion_code_id || row.stripe_fallback_promotion_id) ? row.code : null, redeemed: uses.length, uses: uses.map(u => u.redeemed_at),
    reward: reward ? { status: reward.status, cents: reward.amount_cents, creditedAt: reward.credited_at } : null });
}

async function adminView(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const members = await sql`SELECT r.id, r.full_name, r.email, c.code, count(x.id)::int AS redeemed,
      w.status AS reward_status, w.amount_cents, w.credited_at, w.error
    FROM roster_signups r JOIN referral_codes c ON c.member_id = r.id
    LEFT JOIN referral_redemptions x ON x.code_id = c.id
    LEFT JOIN referral_rewards w ON w.member_id = r.id
    WHERE r.environment = 'production'
    GROUP BY r.id, c.code, w.status, w.amount_cents, w.credited_at, w.error
    ORDER BY count(x.id) DESC, r.id`;
  const recent = await sql`SELECT c.code, x.redeemed_at, a.full_name AS referrer, a.email AS referrer_email, f.full_name AS friend, f.email AS friend_email
    FROM referral_redemptions x JOIN referral_codes c ON c.id = x.code_id JOIN roster_signups a ON a.id = c.member_id
    LEFT JOIN roster_signups f ON f.id = x.signup_id
    WHERE a.environment = 'production' ORDER BY x.redeemed_at DESC LIMIT 100`;
  const arrivals = (await sql`SELECT count(*)::int AS n FROM roster_signups WHERE referred_by_code IS NOT NULL AND environment = 'production'`)[0].n;
  const credited = members.filter(m => m.reward_status === 'credited');
  return reply({ status: 'ok', perMember: CODES_PER_MEMBER,
    summary: { members: members.length, redeemed: members.reduce((n, m) => n + m.redeemed, 0), arrivals,
      credited: credited.length, creditedCents: credited.reduce((n, m) => n + (m.amount_cents || 0), 0),
      failed: members.filter(m => m.reward_status === 'failed').length },
    members: members.map(m => ({ id: m.id, name: m.full_name, email: m.email, code: m.code, redeemed: m.redeemed,
      reward: m.reward_status || null, creditedAt: m.credited_at || null, error: m.error || null })),
    recent: recent.map(r => ({ code: r.code, at: r.redeemed_at, referrer: r.referrer, referrerEmail: r.referrer_email, friend: r.friend || '', friendEmail: r.friend_email || '' })) });
}

async function adminRetry(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number((await readBody(request)).memberId);
  if (!Number.isInteger(id) || id < 1) return reply({ status: 'error', message: 'Pick a member.' }, 400);
  const full = (await sql`SELECT count(x.id)::int AS n FROM referral_codes c LEFT JOIN referral_redemptions x ON x.code_id = c.id WHERE c.member_id = ${id}`)[0];
  if (full.n < CODES_PER_MEMBER) return reply({ status: 'error', message: 'That member has not reached 10 friends yet.' }, 409);
  const r = await issueReward(sql, id);
  return reply({ status: r.status === 'credited' ? 'ok' : 'error', reward: r.status, message: r.error || undefined }, r.status === 'credited' ? 200 : 502);
}

// Owner: make sure every paying member (and every admin account) has a code (members normally get theirs when they open the Invite tab),
// so you can email it to them by hand. Capped per call because each code makes Stripe calls.
async function adminCreateCodes(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const todo = await sql`SELECT r.id FROM roster_signups r
    WHERE r.payment_status = 'paid' AND r.environment = ${process.env.VERCEL_ENV || 'development'}
      AND (r.is_admin = true OR (r.qualified = true AND coalesce(r.subscription_status, 'active') IN ('active', 'trialing')))
      AND NOT EXISTS (SELECT 1 FROM referral_codes c WHERE c.member_id = r.id AND c.stripe_fallback_promotion_id IS NOT NULL)
    ORDER BY r.id LIMIT 10`;
  let made = 0;
  for (const m of todo) { try { if ((await ensureReferralCode(sql, m.id))?.stripe_fallback_promotion_id) made++; } catch { console.error('Referral code failed'); } }
  return reply({ status: 'ok', made, more: todo.length === 10 });
}

// Owner: send a member their code as a real HTML email (hyperlinked button, not a pasted URL).
async function adminSend(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const b = await readBody(request);
  const id = Number(b.memberId);
  const subjectT = String(b.subject ?? '').replace(/[\r\n]+/g, ' ').trim(), textT = String(b.text ?? '').replace(/\r\n/g, '\n').trim();
  if (!Number.isInteger(id) || id < 1) return reply({ status: 'error', message: 'Pick a member.' }, 400);
  if (!subjectT || !textT || subjectT.length > MAX_SUBJECT || textT.length > MAX_BODY) return reply({ status: 'error', message: 'Check the subject and message.' }, 400);
  const m = (await sql`SELECT r.full_name, r.email, c.code FROM roster_signups r JOIN referral_codes c ON c.member_id = r.id WHERE r.id = ${id} ORDER BY c.id LIMIT 1`)[0];
  if (!m) return reply({ status: 'error', message: 'That member has no code yet.' }, 404);
  const vars = { first: (m.full_name || '').split(' ')[0] || 'there', code: m.code, link: `${siteUrl(process.env)}/join?ref=${encodeURIComponent(m.code)}&utm_source=referral`, portal: `${siteUrl(process.env)}/portal` };
  const subject = render(subjectT, vars), body = render(textT, vars);
  try {
    const r = await sendMail({ to: m.email, subject, text: plainText(body), html: toHtml(body), labels: ['referral-invite'] }, { ...process.env, WELCOME_EMAIL_ALLOWLIST: '' });
    if (!r.sent) return reply({ status: 'error', message: 'Email is not set up here.' }, 503);
  } catch { console.error('Referral email failed'); return reply({ status: 'error', message: 'Could not send. Try again.' }, 502); }
  return reply({ status: 'ok' });
}

// Owner: email every paying member their own link, code and progress (once each, ten per call).
async function adminEmailAll(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  try { return reply({ status: 'ok', ...(await emailEveryMember(sql)) }); } catch { console.error('Referral email batch failed'); return reply({ status: 'error', message: 'Could not send. Try again.' }, 502); }
}

export const referralRoutes = {
  'admin-referral-email-all': ['POST', adminEmailAll],
  'admin-referral-codes': ['POST', adminCreateCodes],
  referrals: ['GET', memberView],
  'admin-referrals': ['GET', adminView],
  'admin-referral-retry': ['POST', adminRetry],
  'admin-referral-send': ['POST', adminSend],
};
