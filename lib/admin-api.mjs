// Owner admin: sign in with a one-time link emailed to OWNER_ALERT_EMAIL, then award or remove the Badass Badge.
// Routes are mounted by lib/account-api.mjs under /api/account?action=admin-...
import { neon } from '@neondatabase/serverless';
import { newToken, sha256, parseCookies } from './auth.mjs';
import { sendOwnerMessage, ownerRecipients } from './owner-alert.mjs';
import { siteUrl } from './mailer.mjs';
import { loadDemoEvents, removeDemoEvents } from './demo-events.mjs';

export const OWNER_COOKIE = 'mac_owner';
const SESSION_HOURS = 12, LINK_MINUTES = 30, LINKS_PER_HOUR = 3;
const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }

export async function ownerSession(request, sql = sqlc()) {
  const token = parseCookies(request.headers.get('cookie'))[OWNER_COOKIE];
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM owner_sessions WHERE token_hash = ${sha256(token)} AND expires_at > now()`;
  return rows.length > 0;
}

// Anyone can ask, but the link only ever goes to the owner's inbox, and requests are capped per hour.
async function link(request) {
  const sql = sqlc();
  const note = 'If this site has an owner email set up, a login link is on its way (check spam). It works for 30 minutes.';
  if (!ownerRecipients(process.env).length) return reply({ status: 'ok', message: note });
  const token = newToken();
  const rows = await sql`INSERT INTO owner_tokens (token_hash, expires_at)
    SELECT ${sha256(token)}, now() + (${LINK_MINUTES} || ' minutes')::interval
    WHERE (SELECT count(*) FROM owner_tokens WHERE created_at > now() - interval '1 hour') < ${LINKS_PER_HOUR}
    RETURNING token_hash`;
  if (rows[0]) {
    const url = `${siteUrl(process.env)}/admin?token=${token}`;
    try {
      await sendOwnerMessage({
        subject: 'Mansfield Athletic Club admin login',
        text: `Tap to open the admin page (works once, for ${LINK_MINUTES} minutes):\n${url}\n\nIf you did not ask for this, ignore it.`,
        html: `<p>Tap to open the admin page (works once, for ${LINK_MINUTES} minutes):</p><p><a href="${url}">Open admin</a></p><p>If you did not ask for this, ignore it.</p>`,
      }, process.env, fetch, ['owner-admin-login']);
    } catch { console.error('Owner login email failed'); }
  }
  return reply({ status: 'ok', message: note });
}

async function verify(request) {
  const { token } = await readBody(request);
  if (typeof token !== 'string' || !token) return reply({ status: 'error', message: 'Invalid link.' }, 400);
  const sql = sqlc();
  const used = await sql`UPDATE owner_tokens SET used_at = now() WHERE token_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now() RETURNING token_hash`;
  if (!used[0]) return reply({ status: 'error', message: 'That link expired or was already used. Request a new one.' }, 400);
  const session = newToken();
  await sql`INSERT INTO owner_sessions (token_hash, expires_at) VALUES (${sha256(session)}, now() + (${SESSION_HOURS} || ' hours')::interval)`;
  await sql`DELETE FROM owner_sessions WHERE expires_at < now()`;
  return reply({ status: 'ok' }, 200, { 'Set-Cookie': `${OWNER_COOKIE}=${session}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_HOURS * 3600}` });
}

async function members(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const rows = await sql`SELECT id, full_name, email, created_at, captain_active, badge_verified_at, (avatar IS NOT NULL) AS has_avatar, show_public
    FROM roster_signups WHERE payment_status = 'paid' ORDER BY created_at DESC LIMIT 1000`;
  return reply({ status: 'ok', members: rows.map(r => ({ id: r.id, name: r.full_name, email: r.email, joined: r.created_at, captain: r.captain_active === true, badass: Boolean(r.badge_verified_at), photo: r.has_avatar === true, public: r.show_public === true })) });
}

async function badge(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const { id, on } = await readBody(request);
  if (!Number.isInteger(id) || typeof on !== 'boolean') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const rows = await sql`UPDATE roster_signups SET badge_verified_at = ${on ? new Date().toISOString() : null}
    WHERE id = ${id} AND payment_status = 'paid' RETURNING id`;
  return rows[0] ? reply({ status: 'ok', badass: on }) : reply({ status: 'error', message: 'Member not found.' }, 404);
}

async function demoLoad(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const { email } = await readBody(request);
  const acct = typeof email === 'string' && email.includes('@') ? (await sql`SELECT a.id FROM captain_accounts a JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE lower(r.email) = ${email.trim().toLowerCase()} AND r.captain_active IS TRUE LIMIT 1`)[0] : null;
  if (!acct) return reply({ status: 'error', message: 'No active Captain with that email. Make that member a Captain first.' }, 404);
  const n = await loadDemoEvents(sql, acct.id);
  return reply({ status: 'ok', added: n });
}

async function demoRemove(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  return reply({ status: 'ok', removed: await removeDemoEvents(sql) });
}

async function logout(request) {
  const token = parseCookies(request.headers.get('cookie'))[OWNER_COOKIE];
  if (token) await sqlc()`DELETE FROM owner_sessions WHERE token_hash = ${sha256(token)}`;
  return reply({ status: 'ok' }, 200, { 'Set-Cookie': `${OWNER_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0` });
}

export const adminRoutes = {
  'admin-link': ['POST', link], 'admin-verify': ['POST', verify], 'admin-members': ['GET', members],
  'admin-badge': ['POST', badge], 'admin-demo-load': ['POST', demoLoad], 'admin-demo-remove': ['POST', demoRemove], 'admin-logout': ['POST', logout],
};
