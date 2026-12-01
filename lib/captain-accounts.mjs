// Captain account data layer. Accounts are created only for paid Captain add-on members;
// access requires roster_signups.captain_active (kept in sync by subscription webhooks).
import { newToken, sha256, normalizeEmail } from './auth.mjs';
import { sendInvite } from './captain-email.mjs';
import { siteUrl } from './mailer.mjs';

export async function issueToken(sql, accountId, purpose, ttlMinutes) {
  const token = newToken();
  await sql`INSERT INTO captain_tokens (token_hash, account_id, purpose, expires_at)
    VALUES (${sha256(token)}, ${accountId}, ${purpose}, now() + (${ttlMinutes} || ' minutes')::interval)`;
  return token;
}

export async function consumeToken(sql, token, purposes) {
  const rows = await sql`UPDATE captain_tokens SET used_at = now()
    WHERE token_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now() AND purpose = ANY(${purposes})
    RETURNING account_id`;
  return rows[0]?.account_id ?? null;
}

// Called once per paid member (Captains get Captain wording) (claimed via roster_signups.captain_invited_at). Creates the
// account without a password and emails a set-password link. Failure releases the claim so Stripe retries.
export async function inviteCaptain(sql, row, env = process.env) {
  const captain = row.club_captain === true;
  const claim = await sql`UPDATE roster_signups SET captain_invited_at = now()
    WHERE id = ${row.id} AND captain_invited_at IS NULL RETURNING id`;
  if (!claim[0]) return;
  try {
    const email = normalizeEmail(row.email);
    const acct = await sql`INSERT INTO captain_accounts (roster_signup_id, email) VALUES (${row.id}, ${email})
      ON CONFLICT (email) DO UPDATE SET roster_signup_id = EXCLUDED.roster_signup_id RETURNING id`;
    const token = await issueToken(sql, acct[0].id, 'set_password', 7 * 24 * 60);
    const r = await sendInvite(row.email, { name: row.full_name, captain, link: `${siteUrl(env)}/portal?token=${token}&mode=set` }, env);
    if (!r.sent) await sql`UPDATE roster_signups SET captain_invited_at = NULL WHERE id = ${row.id}`;
  } catch {
    await sql`UPDATE roster_signups SET captain_invited_at = NULL WHERE id = ${row.id}`;
    console.error('Captain invite failed');
  }
}
