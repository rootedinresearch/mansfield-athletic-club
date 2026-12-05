// Members who paid but have never logged in get up to two reminders (about day 2 and day 5 after the first setup email),
// each with a fresh 7-day link. Run by the daily cron. Manual "Resend setup link" in admin uses resendSetup().
import { issueToken } from './captain-accounts.mjs';
import { sendReminder } from './captain-email.mjs';
import { siteUrl } from './mailer.mjs';
import { normalizeEmail } from './auth.mjs';

const DUE = [2, 5]; // days since captain_invited_at for reminder 1 and 2

export async function runSetupReminders(sql, env = process.env, fetchImpl = fetch) {
  const rows = await sql`SELECT a.id, a.email, a.setup_reminders, r.full_name
    FROM captain_accounts a JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE a.last_login_at IS NULL AND r.payment_status = 'paid' AND r.captain_invited_at IS NOT NULL AND a.setup_reminders < 2
      AND r.captain_invited_at < now() - (CASE WHEN a.setup_reminders = 0 THEN ${DUE[0]} ELSE ${DUE[1]} END || ' days')::interval
    ORDER BY r.captain_invited_at LIMIT 50`;
  let sent = 0;
  for (const a of rows) {
    // Claim first so two overlapping runs cannot send the same reminder twice.
    const claim = await sql`UPDATE captain_accounts SET setup_reminders = setup_reminders + 1, last_reminder_at = now()
      WHERE id = ${a.id} AND setup_reminders = ${a.setup_reminders} AND last_login_at IS NULL RETURNING id`;
    if (!claim[0]) continue;
    try {
      const token = await issueToken(sql, a.id, 'magic_login', 7 * 24 * 60);
      const r = await sendReminder(a.email, { name: a.full_name, link: `${siteUrl(env)}/portal?token=${token}&mode=magic` }, env, fetchImpl);
      if (r.sent) sent += 1;
      else await sql`UPDATE captain_accounts SET setup_reminders = ${a.setup_reminders} WHERE id = ${a.id}`; // retry tomorrow
    } catch {
      console.error('Setup reminder failed');
      await sql`UPDATE captain_accounts SET setup_reminders = ${a.setup_reminders} WHERE id = ${a.id}`;
    }
  }
  return sent;
}

// Owner button: a fresh login link to one paid member who has never logged in (also creates the account row if the first invite never got that far).
// reason: 'none' (not a paid member, or already set up), 'recent' (sent in the last minute), 'email' (could not send).
export async function resendSetup(sql, memberId, env = process.env, fetchImpl = fetch) {
  const m = (await sql`SELECT id, full_name, email FROM roster_signups WHERE id = ${memberId} AND payment_status = 'paid'`)[0];
  if (!m) return { ok: false, reason: 'none' };
  const email = normalizeEmail(m.email);
  const acct = (await sql`INSERT INTO captain_accounts (roster_signup_id, email) VALUES (${m.id}, ${email})
    ON CONFLICT (email) DO UPDATE SET roster_signup_id = EXCLUDED.roster_signup_id
    RETURNING id, last_login_at IS NOT NULL AS has_password, (last_reminder_at > now() - interval '60 seconds') AS recent`)[0];
  if (acct.has_password) return { ok: false, reason: 'none' };
  if (acct.recent) return { ok: false, reason: 'recent' };
  await sql`UPDATE captain_accounts SET last_reminder_at = now() WHERE id = ${acct.id}`;
  const token = await issueToken(sql, acct.id, 'magic_login', 7 * 24 * 60);
  const r = await sendReminder(email, { name: m.full_name, link: `${siteUrl(env)}/portal?token=${token}&mode=magic` }, env, fetchImpl);
  return r.sent ? { ok: true } : { ok: false, reason: 'email' };
}
