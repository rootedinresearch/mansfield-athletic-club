import { neon } from '@neondatabase/serverless';
import { hashPassword, verifyPassword, validPassword, newToken, sha256, parseCookies, sessionCookie, clearSessionCookie, normalizeEmail, DUMMY_HASH, SESSION_DAYS, COOKIE_NAME } from './auth.mjs';
import { issueToken, consumeToken } from './captain-accounts.mjs';
import { sendReset } from './captain-email.mjs';

const MAX_FAILS = 8; // per email per 15 minutes

const reply = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

function guard(request, method = 'POST') {
  if (request.method !== method) return new Response(null, { status: 405, headers: { Allow: method } });
  const sent = request.headers.get('origin');
  if (method === 'POST' && sent && sent !== new URL(request.url).origin) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  if (!process.env.DATABASE_URL) return reply({ status: 'error', message: 'Not available.' }, 503);
  return null;
}
async function body(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }

export async function login(request) {
  const g = guard(request); if (g) return g;
  const { email: rawEmail, password } = await body(request);
  const email = normalizeEmail(rawEmail);
  if (!email || typeof password !== 'string') return reply({ status: 'error', message: 'Enter your email and password.' }, 400);
  const sql = neon(process.env.DATABASE_URL);
  const fails = await sql`SELECT count(*)::int AS n FROM captain_login_attempts WHERE email = ${email} AND ok = false AND at > now() - interval '15 minutes'`;
  if (fails[0].n >= MAX_FAILS) return reply({ status: 'error', message: 'Too many attempts. Try again in 15 minutes or reset your password.' }, 429);
  const rows = await sql`SELECT a.id, a.password_hash, r.full_name, (r.payment_status = 'paid') AS active
    FROM captain_accounts a JOIN roster_signups r ON r.id = a.roster_signup_id WHERE a.email = ${email}`;
  const acct = rows[0];
  const ok = await verifyPassword(password, acct?.password_hash || DUMMY_HASH) && Boolean(acct?.password_hash);
  await sql`INSERT INTO captain_login_attempts (email, ok) VALUES (${email}, ${ok})`;
  if (!ok) return reply({ status: 'error', message: 'Incorrect email or password.' }, 401);
  if (!acct.active) return reply({ status: 'error', message: 'Your membership is not active. Check your membership or contact us.' }, 403);
  const token = newToken();
  await sql`DELETE FROM captain_sessions WHERE expires_at < now()`;
  await sql`INSERT INTO captain_sessions (token_hash, account_id, expires_at) VALUES (${sha256(token)}, ${acct.id}, now() + (${SESSION_DAYS} || ' days')::interval)`;
  await sql`UPDATE captain_accounts SET last_login_at = now() WHERE id = ${acct.id}`;
  return reply({ status: 'ok', name: acct.full_name }, 200, { 'Set-Cookie': sessionCookie(token) });
}

export async function logout(request) {
  const g = guard(request); if (g) return g;
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  if (token) await neon(process.env.DATABASE_URL)`DELETE FROM captain_sessions WHERE token_hash = ${sha256(token)}`;
  return reply({ status: 'ok' }, 200, { 'Set-Cookie': clearSessionCookie() });
}

// Always answers the same way so it can't be used to discover which emails have accounts.
export async function forgot(request) {
  const g = guard(request); if (g) return g;
  const email = normalizeEmail((await body(request)).email);
  const generic = reply({ status: 'ok', message: 'If that email has a Captain account, a reset link is on its way.' });
  if (!email) return generic;
  const sql = neon(process.env.DATABASE_URL);
  const rows = await sql`SELECT a.id, (r.payment_status = 'paid') AS active FROM captain_accounts a JOIN roster_signups r ON r.id = a.roster_signup_id WHERE a.email = ${email}`;
  if (!rows[0]?.active) return generic;
  const recent = await sql`SELECT count(*)::int AS n FROM captain_tokens WHERE account_id = ${rows[0].id} AND purpose = 'reset_password' AND created_at > now() - interval '1 hour'`;
  if (recent[0].n >= 3) return generic;
  try {
    const token = await issueToken(sql, rows[0].id, 'reset_password', 60);
    await sendReset(email, { link: `${new URL(request.url).origin}/portal?token=${token}&mode=reset` }, process.env);
  } catch { console.error('Captain reset email failed'); }
  return generic;
}

// Sets the password from a one-time invite or reset token; signs out all existing sessions.
export async function reset(request) {
  const g = guard(request); if (g) return g;
  const { token, password } = await body(request);
  if (!validPassword(password)) return reply({ status: 'error', message: 'Use a password of 10 to 200 characters.' }, 400);
  if (typeof token !== 'string' || token.length < 20) return reply({ status: 'error', message: 'This link is invalid or has expired.' }, 400);
  const sql = neon(process.env.DATABASE_URL);
  const accountId = await consumeToken(sql, token, ['set_password', 'reset_password']);
  if (!accountId) return reply({ status: 'error', message: 'This link is invalid or has expired.' }, 400);
  await sql`UPDATE captain_accounts SET password_hash = ${await hashPassword(password)} WHERE id = ${accountId}`;
  await sql`DELETE FROM captain_sessions WHERE account_id = ${accountId}`;
  return reply({ status: 'ok' });
}

// Active session for a paid member (Captains are members with captain_active).
export async function currentMember(request, sql = neon(process.env.DATABASE_URL)) {
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  if (!token) return null;
  const rows = await sql`SELECT a.id AS account_id, a.email, r.id AS member_id, r.full_name, r.captain_active, r.notify_pref, r.billing_period, r.club_captain, r.created_at AS member_since FROM captain_sessions s
    JOIN captain_accounts a ON a.id = s.account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now() AND r.payment_status = 'paid'`;
  return rows[0] || null;
}

export async function session(request) {
  const g = guard(request, 'GET'); if (g) return g;
  const me = await currentMember(request);
  return me ? reply({ authenticated: true, name: me.full_name, email: me.email, captain: me.captain_active === true, notifyPref: me.notify_pref, billingPeriod: me.billing_period })
    : reply({ authenticated: false }, 401);
}
