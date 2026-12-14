// The personal referral email: each member's own code and link, who has joined so far, and what is left to earn.
// Sent (1) to every paying member when the owner presses "Email members" in /admin Referrals (once each),
// (2) to the referrer when a friend's payment completes ("3 of 10"), and (3) at 10 ("3 months free").
import { sendMail, siteUrl } from './mailer.mjs';
import { toHtml, plainText, inviteLinks } from './email-templates.mjs';
import { ensureReferralCode, CODES_PER_MEMBER, REWARD_CENTS } from './referrals.mjs';

const ACTIVE = ['active', 'trialing'];
const dollars = c => `$${(c / 100).toFixed(2)}`;
export const shortName = n => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : (p[0] || 'A friend'); };

// Pure: { subject, text, html, link }. `friends` is the list of names who joined with this member's code, oldest first.
export function referralEmail({ first = 'there', code, origin, friends = [], rewardStatus = null, kind = 'status', newFriend = '' }) {
  const { link, share, fb } = inviteLinks({ origin, code, first });
  const n = friends.length, left = Math.max(CODES_PER_MEMBER - n, 0), reward = dollars(REWARD_CENTS);
  const done = n >= CODES_PER_MEMBER;
  const subject = done ? `${first}, all ${CODES_PER_MEMBER} joined. 3 months free.`
    : kind === 'joined' ? `${newFriend || 'A friend'} joined with your link. ${n} of ${CODES_PER_MEMBER}.`
    : n ? `Your referrals: ${n} of ${CODES_PER_MEMBER} so far` : `Your referral link: ${CODES_PER_MEMBER} free months to give`;
  const lines = [`Hi ${first},`, ''];
  if (kind === 'joined' && !done) lines.push(`${newFriend || 'A friend'} just joined and paid with your link. That is ${n} of ${CODES_PER_MEMBER}.`, '');
  if (done) {
    lines.push(`All ${CODES_PER_MEMBER} friends joined and paid. You earned 3 months free (${reward}).`,
      rewardStatus === 'credited' ? 'The credit is on your account now and comes off your next renewals.' : 'We are adding the credit to your account. If you do not see it within a day, reply to this email.', '');
  } else {
    lines.push(`Your personal link gives a friend their first month free. ${left === CODES_PER_MEMBER ? `You have ${CODES_PER_MEMBER} to give.` : `${left} left to give.`} When all ${CODES_PER_MEMBER} have joined and paid, you get 3 months free (${reward}).`, '');
  }
  lines.push('YOUR LINK', `[Share your link](${link})`, '', `Your code is ${code}. Send the link, not the code: the link applies the free month for them automatically. Monthly plan only.`, '');
  if (n) lines.push(`JOINED SO FAR (${n} of ${CODES_PER_MEMBER})`, ...friends.map((f, i) => `${i + 1}. ${f}`), '');
  else lines.push(`JOINED SO FAR (0 of ${CODES_PER_MEMBER})`, 'Nobody yet. Send it to the guys you would pick for your team.', '');
  if (!done) lines.push('ONE TAP', `[Share on Facebook](${fb})`, `[Post or text it from your share page](${share})`, '');
  lines.push('Greg', 'Mansfield Athletic Club');
  const text = lines.join('\n');
  return { subject, text: plainText(text), html: toHtml(text), link };
}

// Load one member's referral data. Creates their code (and the Stripe codes behind it) if they do not have one.
export async function loadReferralView(sql, memberId, env = process.env, fetchImpl = fetch) {
  const m = (await sql`SELECT id, full_name, email, qualified, payment_status, subscription_status FROM roster_signups WHERE id = ${memberId}`)[0];
  if (!m || m.payment_status !== 'paid' || m.qualified !== true || !ACTIVE.includes(m.subscription_status || 'active')) return null;
  const row = await ensureReferralCode(sql, memberId, env, fetchImpl);
  if (!row || !(row.stripe_promotion_code_id || row.stripe_fallback_promotion_id)) return null; // never email a code that does not work yet
  const friends = (await sql`SELECT f.full_name FROM referral_redemptions x LEFT JOIN roster_signups f ON f.id = x.signup_id WHERE x.code_id = ${row.id} ORDER BY x.id`).map(r => shortName(r.full_name));
  const reward = (await sql`SELECT status FROM referral_rewards WHERE member_id = ${memberId}`)[0];
  return { member: m, codeId: row.id, code: row.code, friends, rewardStatus: reward?.status || null };
}

// Never throws. Returns true when an email went out.
export async function sendReferralEmail(sql, memberId, kind = 'status', env = process.env, fetchImpl = fetch) {
  try {
    const v = await loadReferralView(sql, memberId, env, fetchImpl);
    if (!v) return false;
    const mail = referralEmail({ first: String(v.member.full_name || '').split(' ')[0] || 'there', code: v.code, origin: siteUrl(env), friends: v.friends,
      rewardStatus: v.rewardStatus, kind, newFriend: v.friends[v.friends.length - 1] || '' });
    const r = await sendMail({ to: v.member.email, subject: mail.subject, text: mail.text, html: mail.html, labels: ['referral-status', kind] }, env, fetchImpl);
    if (r.sent && kind === 'status') await sql`UPDATE referral_codes SET status_emailed_at = now() WHERE id = ${v.codeId}`;
    return Boolean(r.sent);
  } catch { console.error('Referral email failed'); return false; }
}

// Owner action: every paying member who has not had this email yet. Ten per call (each new code makes Stripe calls); tap again for more.
export async function emailEveryMember(sql, env = process.env, fetchImpl = fetch) {
  const todo = await sql`SELECT r.id FROM roster_signups r
    LEFT JOIN referral_codes c ON c.member_id = r.id
    WHERE r.payment_status = 'paid' AND r.qualified = true AND r.environment = ${env.VERCEL_ENV || 'development'}
      AND coalesce(r.subscription_status, 'active') IN ('active', 'trialing') AND c.status_emailed_at IS NULL
    ORDER BY r.id LIMIT 10`;
  let sent = 0;
  for (const m of todo) if (await sendReferralEmail(sql, m.id, 'status', env, fetchImpl)) sent++;
  return { sent, tried: todo.length, more: todo.length === 10 };
}
