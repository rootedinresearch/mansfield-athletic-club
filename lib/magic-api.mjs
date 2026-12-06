// Magic-link login: the member enters an email, gets a one-time link, and presses a button to sign in.
// Routes (mounted by lib/account-api.mjs): magic-request (email) and magic-verify (token).
// The link only opens the portal page; the sign-in happens on a button press (POST), so email security
// scanners that open links cannot use up the token.
import { neon } from '@neondatabase/serverless';
import { newToken, sha256, sessionCookie, normalizeEmail, SESSION_DAYS } from './auth.mjs';
import { issueLimitedToken, consumeToken } from './captain-accounts.mjs';
import { sendMagic } from './captain-email.mjs';
import { siteUrl } from './mailer.mjs';

export const MAGIC_TTL_MINUTES = 15;
const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

// Always answers the same way, so it cannot be used to find out which emails have accounts.
async function request_(request) {
  const email = normalizeEmail((await readBody(request)).email);
  const generic = reply({ status: 'ok', message: 'If that email belongs to a member, a login link is on its way. It works for 15 minutes. Check your spam folder; it typically lands there.' });
  if (!EMAIL_RE.test(email) || email.length > 254) return generic;
  const sql = neon(process.env.DATABASE_URL);
  const rows = await sql`SELECT a.id, r.full_name, (r.payment_status = 'paid') AS active FROM captain_accounts a
    JOIN roster_signups r ON r.id = a.roster_signup_id WHERE a.email = ${email}`;
  if (!rows[0]?.active) return generic;
  try {
    const token = await issueLimitedToken(sql, rows[0].id, 'magic_login', MAGIC_TTL_MINUTES, 5);
    if (!token) return generic; // hourly allowance used up
    await sendMagic(email, { first: String(rows[0].full_name || '').split(' ')[0], link: `${siteUrl(process.env)}/portal?token=${token}&mode=magic` }, process.env);
  } catch { console.error('Magic link email failed'); }
  return generic;
}

async function verify(request) {
  const { token } = await readBody(request);
  if (typeof token !== 'string' || token.length < 20) return reply({ status: 'error', message: 'This link is invalid or has expired. Request a new one.' }, 400);
  const sql = neon(process.env.DATABASE_URL);
  const accountId = await consumeToken(sql, token, ['magic_login']);
  if (!accountId) return reply({ status: 'error', message: 'This link is invalid or has expired. Request a new one.' }, 400);
  const acct = (await sql`SELECT a.id, r.full_name, (r.payment_status = 'paid') AS active FROM captain_accounts a
    JOIN roster_signups r ON r.id = a.roster_signup_id WHERE a.id = ${accountId}`)[0];
  if (!acct?.active) return reply({ status: 'error', message: 'Your membership is not active. Check your membership or contact us.' }, 403);
  const session = newToken();
  await sql`DELETE FROM captain_sessions WHERE expires_at < now()`;
  await sql`INSERT INTO captain_sessions (token_hash, account_id, expires_at) VALUES (${sha256(session)}, ${acct.id}, now() + (${SESSION_DAYS} || ' days')::interval)`;
  await sql`UPDATE captain_accounts SET last_login_at = now() WHERE id = ${acct.id}`;
  return reply({ status: 'ok', name: acct.full_name }, 200, { 'Set-Cookie': sessionCookie(session) });
}

export const magicRoutes = { 'magic-request': ['POST', request_], 'magic-verify': ['POST', verify] };
