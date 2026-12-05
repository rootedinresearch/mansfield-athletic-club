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

// Same atomic hourly allowance as the reset token, for any purpose (used by magic-link login). Null = over limit.
export async function issueLimitedToken(sql, accountId, purpose, ttlMinutes, limit) {
  const token = newToken();
  const insert = sql`INSERT INTO captain_tokens (token_hash, account_id, purpose, expires_at)
    SELECT ${sha256(token)}, ${accountId}, ${purpose}, now() + (${ttlMinutes} || ' minutes')::interval
    WHERE (SELECT count(*) FROM captain_tokens WHERE account_id = ${accountId} AND purpose = ${purpose}
      AND created_at > now() - interval '1 hour') < ${limit}
    RETURNING token_hash`;
  let rows;
  if (typeof sql.transaction === 'function') rows = (await sql.transaction([sql`SELECT pg_advisory_xact_lock(${2000000000 + Number(accountId)})`, insert]))[1];
  else rows = await insert;
  return rows[0] ? token : null;
}

// Reserves one of the account's hourly reset allowances atomically: a transaction-scoped advisory lock
// serializes concurrent requests so a burst cannot all pass the count before any insert. Null = over limit.
export async function issueResetToken(sql, accountId, limit = 3, ttlMinutes = 60) {
  const token = newToken();
  const insert = sql`INSERT INTO captain_tokens (token_hash, account_id, purpose, expires_at)
    SELECT ${sha256(token)}, ${accountId}, 'reset_password', now() + (${ttlMinutes} || ' minutes')::interval
    WHERE (SELECT count(*) FROM captain_tokens WHERE account_id = ${accountId} AND purpose = 'reset_password'
      AND created_at > now() - interval '1 hour') < ${limit}
    RETURNING token_hash`;
  let rows;
  if (typeof sql.transaction === 'function') rows = (await sql.transaction([sql`SELECT pg_advisory_xact_lock(${accountId})`, insert]))[1];
  else rows = await insert;
  return rows[0] ? token : null;
}

// Reserves one of the account's hourly email-change allowances (same atomic pattern as password reset).
// The new address is stored with the token; nothing changes until the link is confirmed. Null = over limit.
export async function issueEmailChangeToken(sql, accountId, newEmail, limit = 3, ttlMinutes = 60) {
  const token = newToken();
  const insert = sql`INSERT INTO captain_tokens (token_hash, account_id, purpose, new_email, expires_at)
    SELECT ${sha256(token)}, ${accountId}, 'change_email', ${newEmail}, now() + (${ttlMinutes} || ' minutes')::interval
    WHERE (SELECT count(*) FROM captain_tokens WHERE account_id = ${accountId} AND purpose = 'change_email'
      AND created_at > now() - interval '1 hour') < ${limit}
    RETURNING token_hash`;
  let rows;
  if (typeof sql.transaction === 'function') rows = (await sql.transaction([sql`SELECT pg_advisory_xact_lock(${1000000000 + Number(accountId)})`, insert]))[1];
  else rows = await insert;
  return rows[0] ? token : null;
}

export async function consumeToken(sql, token, purposes) {
  const rows = await sql`UPDATE captain_tokens SET used_at = now()
    WHERE token_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now() AND purpose = ANY(${purposes})
    RETURNING account_id`;
  return rows[0]?.account_id ?? null;
}

// Called once per paid member (claimed via roster_signups.captain_invited_at); Captains get Captain wording.
// Creates the account without a password and emails a one-click login link (valid 7 days). Returns false when sending failed
// (claim released) so the Stripe webhook can answer 500 and Stripe retries; returns true when sent,
// already done, or deliberately skipped (email disabled / preview allowlist).
export async function inviteCaptain(sql, row, env = process.env, fetchImpl = fetch) {
  const captain = row.club_captain === true;
  const claim = await sql`UPDATE roster_signups SET captain_invited_at = now()
    WHERE id = ${row.id} AND captain_invited_at IS NULL RETURNING id`;
  if (!claim[0]) return true;
  try {
    const email = normalizeEmail(row.email);
    const acct = await sql`INSERT INTO captain_accounts (roster_signup_id, email) VALUES (${row.id}, ${email})
      ON CONFLICT (email) DO UPDATE SET roster_signup_id = EXCLUDED.roster_signup_id RETURNING id`;
    const token = await issueToken(sql, acct[0].id, 'magic_login', 7 * 24 * 60);
    const r = await sendInvite(row.email, { name: row.full_name, captain, link: `${siteUrl(env)}/portal?token=${token}&mode=magic` }, env, fetchImpl);
    if (r.sent) return true;
    await sql`UPDATE roster_signups SET captain_invited_at = NULL WHERE id = ${row.id}`;
    return r.skipped === true;
  } catch {
    await sql`UPDATE roster_signups SET captain_invited_at = NULL WHERE id = ${row.id}`;
    console.error('Captain invite failed');
    return false;
  }
}
