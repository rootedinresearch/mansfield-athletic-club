// Owner admin: sign in with a one-time link emailed to OWNER_ALERT_EMAIL, then award or remove the Badass Badge.
// Routes are mounted by lib/account-api.mjs under /api/account?action=admin-...
import { neon } from '@neondatabase/serverless';
import { newToken, sha256, parseCookies, COOKIE_NAME } from './auth.mjs';
import { sendOwnerMessage, ownerRecipients } from './owner-alert.mjs';
import { sendMail } from './mailer.mjs';
import { DEFAULT_INBOX } from './welcome-email.mjs';
import { RESEND_SECONDS } from './lead-outreach.mjs';
import { siteUrl } from './mailer.mjs';
import { resendSetup } from './setup-reminders.mjs';
import { loadTemplate, render, toHtml, toPlain } from './email-templates.mjs';
import { loadDemoEvents, removeDemoEvents } from './demo-events.mjs';
import { validateEvent, weeklyStart } from './events-core.mjs';
import { notifyRealtime } from './events-store.mjs';
import { funnelView, setSeriesEnabled, seriesEnabled } from './lead-series.mjs';
import { adminMessages, deleteMessage, setPinned, messageEvent } from './chat-store.mjs';

export const OWNER_COOKIE = 'mac_owner';
const SESSION_HOURS = 12, LINK_MINUTES = 30, LINKS_PER_HOUR = 3;
const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }

// The emailed-link owner session (only this one may grant or remove admin rights).
export async function ownerLinkSession(request, sql = sqlc()) {
  const token = parseCookies(request.headers.get('cookie'))[OWNER_COOKIE];
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM owner_sessions WHERE token_hash = ${sha256(token)} AND expires_at > now()`;
  return rows.length > 0;
}

// Admin access: the emailed-link owner session, or a signed-in member portal session whose account is marked admin.
export async function ownerSession(request, sql = sqlc()) {
  if (await ownerLinkSession(request, sql)) return true;
  const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM captain_sessions s
    JOIN captain_accounts a ON a.id = s.account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now() AND r.is_admin = true`;
  return rows.length > 0;
}

// An admin (owner link or a portal admin) marks a member as an admin or removes it. An admin signs in at /portal and opens /admin from there.
async function setAdmin(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || typeof body.on !== 'boolean') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const rows = await sql`UPDATE roster_signups SET is_admin = ${body.on} WHERE id = ${id} AND payment_status = 'paid' RETURNING id`;
  return rows[0] ? reply({ status: 'ok', admin: body.on }) : reply({ status: 'error', message: 'Member not found.' }, 404);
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
  const rows = await sql`SELECT id, full_name, email, created_at, captain_active, captain_granted, club_captain, is_admin, badge_verified_at, (avatar IS NOT NULL) AS has_avatar, show_public, meets_profile, quiz_reasons,
      EXISTS (SELECT 1 FROM captain_accounts a WHERE a.roster_signup_id = roster_signups.id AND (a.password_hash IS NOT NULL OR a.last_login_at IS NOT NULL)) AS has_account
    FROM roster_signups WHERE payment_status = 'paid' ORDER BY created_at DESC LIMIT 1000`;
  return reply({ status: 'ok', members: rows.map(r => ({ id: r.id, name: r.full_name, email: r.email, joined: r.created_at, captain: r.captain_active === true, granted: r.captain_granted === true, admin: r.is_admin === true, paidCaptain: r.club_captain === true, badass: Boolean(r.badge_verified_at), photo: r.has_avatar === true, public: r.show_public === true, account: r.has_account === true, meets: r.meets_profile, reasons: r.quiz_reasons || '' })) });
}

const fromAddress = () => process.env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;

// Lead email series: the badge-bar funnel and the on/off switch. Owner-only.
async function leadFunnel(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  return reply({ status: 'ok', ...(await funnelView(sql)) });
}
async function leadSeriesToggle(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const b = await readBody(request);
  if (typeof b.enabled !== 'boolean') return reply({ status: 'error', message: 'Choose on or off.' }, 400);
  await setSeriesEnabled(sql, b.enabled);
  return reply({ status: 'ok', enabled: await seriesEnabled(sql) });
}

async function leads(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  // Everyone who submitted the join form and has not paid (live site only). Owner-only.
  const rows = await sql`SELECT r.id, r.full_name, r.email, r.phone, r.created_at, r.qualified, r.checkout_started_at, r.utm_source, r.billing_period, r.sms_consent, r.sms_consent_at, r.meets_profile, r.quiz_reasons,
      (SELECT count(*) FROM lead_emails e WHERE e.roster_signup_id = r.id AND e.status = 'sent')::int AS sent_count,
      (SELECT max(e.sent_at) FROM lead_emails e WHERE e.roster_signup_id = r.id AND e.status = 'sent') AS last_sent
    FROM roster_signups r WHERE coalesce(r.payment_status, '') <> 'paid' AND r.environment = 'production' ORDER BY r.created_at DESC LIMIT 1000`;
  return reply({ status: 'ok', from: fromAddress(), leads: rows.map(r => ({ id: r.id, name: r.full_name, email: r.email, phone: r.phone, created: r.created_at, qualified: r.qualified !== false, checkout: Boolean(r.checkout_started_at), source: r.utm_source, plan: r.billing_period, sms: r.sms_consent === true, smsAt: r.sms_consent_at, meets: r.meets_profile, reasons: r.quiz_reasons || '', sentCount: r.sent_count, lastSent: r.last_sent })) });
}

// Everything sent to one lead, newest first, exactly as it went out. Owner-only.
async function leadEmails(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return reply({ status: 'error', message: 'Missing lead.' }, 400);
  const rows = await sql`SELECT id, sent_at, from_address, to_address, subject, body_text, status, error FROM lead_emails WHERE roster_signup_id = ${id} ORDER BY sent_at DESC LIMIT 50`;
  return reply({ status: 'ok', emails: rows.map(r => ({ id: r.id, sentAt: r.sent_at, from: r.from_address, to: r.to_address, subject: r.subject, text: r.body_text, result: r.status, error: r.error })) });
}

// Owner-only: send the finish-your-signup follow-up to one lead from the club AgentMail inbox (not the owner's own mail app). Every attempt is logged.
async function emailLead(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number((await readBody(request)).id); // ids come back from Postgres BIGINT as strings
  const rows = Number.isInteger(id) && id > 0 ? await sql`SELECT full_name, email, request_id FROM roster_signups WHERE id = ${id} AND coalesce(payment_status, '') <> 'paid'` : [];
  if (!rows[0]) return reply({ status: 'error', message: 'Lead not found.' }, 404);
  const recent = await sql`SELECT 1 FROM lead_emails WHERE roster_signup_id = ${id} AND status = 'sent' AND sent_at > now() - (${RESEND_SECONDS} || ' seconds')::interval`;
  if (recent.length) return reply({ status: 'error', message: `Already emailed in the last ${RESEND_SECONDS} seconds.` }, 429);
  const first = (rows[0].full_name || '').split(' ')[0] || 'there';
  const link = `${siteUrl(process.env)}/api/pay?r=${encodeURIComponent(rows[0].request_id)}`; // straight to Stripe Checkout, no quiz
  const tpl = await loadTemplate(sql, 'lead-followup');
  const vars = { first, link };
  const subject = render(tpl.subject, vars);
  const raw = render(tpl.text, vars);
  const text = toPlain(raw); // plain-text copy shows the full link
  const html = toHtml(raw); // HTML copy shows a button
  const logged_text = raw.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '[$1 button]');
  let status = 'sent', error = null;
  try {
    // Owner-initiated, so the preview allowlist does not apply.
    const r = await sendMail({ to: rows[0].email, subject, text, html, labels: ['lead-followup'] }, { ...process.env, WELCOME_EMAIL_ALLOWLIST: '' });
    if (!r.sent) { status = 'skipped'; error = 'Email is not set up here.'; }
  } catch { console.error('Lead email failed'); status = 'failed'; error = 'Could not send. Try again.'; }
  const logged = (await sql`INSERT INTO lead_emails (roster_signup_id, from_address, to_address, subject, body_text, status, error)
    VALUES (${id}, ${fromAddress()}, ${rows[0].email}, ${subject}, ${logged_text}, ${status}, ${error}) RETURNING sent_at`)[0];
  if (status !== 'sent') return reply({ status: 'error', message: error }, status === 'failed' ? 502 : 503);
  return reply({ status: 'ok', sentAt: logged.sent_at, from: fromAddress() });
}

async function resendSetupLink(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number((await readBody(request)).id);
  if (!Number.isSafeInteger(id) || id < 1) return reply({ status: 'error', message: 'Bad request.' }, 400);
  const r = await resendSetup(sql, id);
  if (r.ok) return reply({ status: 'ok' });
  const msg = { none: 'That member already set up their login, or is not a paid member.', recent: 'A link was just sent. Wait a minute before sending another.', email: 'Email is not set up here, so nothing was sent.' }[r.reason];
  return reply({ status: 'error', message: msg }, r.reason === 'email' ? 503 : r.reason === 'recent' ? 429 : 404);
}

async function badge(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const id = Number(body.id), on = body.on; // Postgres BIGINT ids reach the browser as strings
  if (!Number.isSafeInteger(id) || typeof on !== 'boolean') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const rows = await sql`UPDATE roster_signups SET badge_verified_at = ${on ? new Date().toISOString() : null}
    WHERE id = ${id} AND payment_status = 'paid' RETURNING id`;
  return rows[0] ? reply({ status: 'ok', badass: on }) : reply({ status: 'error', message: 'Member not found.' }, 404);
}

// Owner grants or removes Captain without a Captain subscription. A grant survives Stripe subscription
// syncs (captain_granted is OR-ed in). Removing it leaves Captain on only if they pay for the add-on.
async function captain(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const id = Number(body.id), on = body.on;
  if (!Number.isSafeInteger(id) || typeof on !== 'boolean') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const rows = on
    ? await sql`UPDATE roster_signups SET captain_granted = true, captain_active = true
        WHERE id = ${id} AND payment_status = 'paid' RETURNING id, captain_active`
    : await sql`UPDATE roster_signups SET captain_granted = false,
        captain_active = (club_captain = true AND coalesce(subscription_status, 'active') IN ('active', 'trialing'))
        WHERE id = ${id} AND payment_status = 'paid' RETURNING id, captain_active`;
  return rows[0] ? reply({ status: 'ok', granted: on, captain: rows[0].captain_active === true }) : reply({ status: 'error', message: 'Paid member not found.' }, 404);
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

// Every game on the schedule, any status, newest start first, with who made it and how many are in.
async function eventsList(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const rows = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, e.notes, e.status, e.owner_comment, e.created_at, e.capacity, e.sub_spots,
      r.full_name AS creator, r.email AS creator_email,
      (SELECT count(*)::int FROM event_rsvps x WHERE x.event_id = e.id AND x.role = 'player') AS players,
      (SELECT count(*)::int FROM event_rsvps x WHERE x.event_id = e.id AND x.role <> 'player') AS subs,
      (SELECT count(*)::int FROM game_messages g WHERE g.event_id = e.id AND g.kind = 'user' AND g.deleted_at IS NULL) AS chat_messages
    FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    ORDER BY e.starts_at DESC LIMIT 500`;
  const counts = {}; rows.forEach(e => { counts[e.status] = (counts[e.status] || 0) + 1; });
  const spots = (await sql`SELECT DISTINCT ON (location_name) location_name, lat, lng, sport, capacity, sub_spots, notes FROM events WHERE status <> 'declined' ORDER BY location_name, starts_at DESC LIMIT 100`)
    .map(x => ({ name: x.location_name, lat: Number(x.lat), lng: Number(x.lng), sport: x.sport, capacity: x.capacity, subSpots: x.sub_spots, notes: x.notes || '' }));
  return reply({ status: 'ok', counts, spots, events: rows.map(e => ({ id: e.id, sport: e.sport, startsAt: e.starts_at, location: e.location_name, notes: e.notes || '',
    status: e.status, ownerComment: e.owner_comment || '', created: e.created_at, capacity: e.capacity, subSpots: e.sub_spots, creator: e.creator, creatorEmail: e.creator_email, players: e.players, subs: e.subs, chatMessages: e.chat_messages })) });
}


// Per-game chat moderation: read every message (deleted ones marked), delete, pin or unpin.
async function chatMessages(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number(new URL(request.url).searchParams.get('id')) || 0;
  if (!id) return reply({ status: 'error', message: 'Bad request.' }, 400);
  return reply({ status: 'ok', messages: await adminMessages(sql, id) });
}
async function chatDelete(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const id = Number(new URL(request.url).searchParams.get('id')) || 0;
  return id && (await deleteMessage(sql, id)) ? reply({ status: 'ok' }) : reply({ status: 'error', message: 'Message not found.' }, 404);
}
async function chatPin(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request), id = Number(body.id) || 0;
  const ev = id ? await messageEvent(sql, id) : null;
  if (!ev) return reply({ status: 'error', message: 'Message not found.' }, 404);
  return (await setPinned(sql, id, ev.event_id, body.pinned !== false)) ? reply({ status: 'ok', pinned: body.pinned !== false }) : reply({ status: 'error', message: 'Message not found.' }, 404);
}

// Phone-first "what is happening" snapshot: games happening around now with who is in, and each new member's
// progress from paying through logging in and their first RSVP. Owner-only.
async function today(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const games = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, e.status, e.capacity, e.sub_spots, r.full_name AS host
    FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE e.status IN ('approved', 'pending') AND e.starts_at > now() - interval '3 hours' AND e.starts_at < now() + interval '7 days'
    ORDER BY e.starts_at ASC LIMIT 20`;
  const ids = games.map(g => g.id);
  const rsvps = ids.length ? await sql`SELECT x.event_id, x.role, x.checked_in_at, x.created_at, s.full_name
    FROM event_rsvps x JOIN roster_signups s ON s.id = x.roster_signup_id WHERE x.event_id = ANY(${ids}) ORDER BY x.created_at ASC` : [];
  const people = await sql`SELECT r.id, r.full_name, r.email, r.phone, r.paid_at, r.created_at, r.billing_period, r.terms_accepted_at, r.welcome_emailed_at, r.owner_notified_at, r.badge_verified_at,
      (r.avatar IS NOT NULL) AS has_avatar, r.subscription_status, r.cancel_at_period_end, r.environment,
      EXISTS (SELECT 1 FROM captain_accounts a WHERE a.roster_signup_id = r.id AND (a.password_hash IS NOT NULL OR a.last_login_at IS NOT NULL)) AS logged_in,
      (SELECT count(*)::int FROM event_rsvps x WHERE x.roster_signup_id = r.id) AS rsvps
    FROM roster_signups r WHERE r.payment_status = 'paid' AND r.environment = 'production' AND coalesce(r.paid_at, r.created_at) > now() - interval '21 days'
    ORDER BY coalesce(r.paid_at, r.created_at) DESC LIMIT 30`;
  const started = await sql`SELECT id, full_name, email, phone, checkout_started_at FROM roster_signups
    WHERE coalesce(payment_status, '') <> 'paid' AND environment = 'production' AND checkout_started_at > now() - interval '3 days'
    ORDER BY checkout_started_at DESC LIMIT 10`;
  const pending = (await sql`SELECT count(*)::int AS n FROM events WHERE status = 'pending' AND starts_at > now()`)[0]?.n || 0;
  return reply({ status: 'ok', pending,
    games: games.map(g => ({ id: g.id, sport: g.sport, startsAt: g.starts_at, location: g.location_name, status: g.status, host: g.host, capacity: g.capacity, subSpots: g.sub_spots,
      players: rsvps.filter(x => x.event_id === g.id && x.role === 'player').map(x => ({ name: x.full_name, in: Boolean(x.checked_in_at) })),
      subs: rsvps.filter(x => x.event_id === g.id && x.role === 'sub').map(x => x.full_name), waitlist: rsvps.filter(x => x.event_id === g.id && x.role === 'wait').length })),
    members: people.map(m => ({ id: m.id, name: m.full_name, email: m.email, phone: m.phone, paidAt: m.paid_at || m.created_at, plan: m.billing_period === 'annual' ? 'Annual' : 'Monthly',
      steps: [
        { key: 'paid', label: 'Paid', done: true },
        { key: 'terms', label: 'Waiver signed', done: Boolean(m.terms_accepted_at) },
        { key: 'welcome', label: 'Welcome email sent', done: Boolean(m.welcome_emailed_at) },
        { key: 'alert', label: 'You were alerted', done: Boolean(m.owner_notified_at) },
        { key: 'login', label: 'Logged in', done: m.logged_in === true },
        { key: 'photo', label: 'Photo added', done: m.has_avatar === true },
        { key: 'badge', label: 'Mile proof verified', done: Boolean(m.badge_verified_at) },
        { key: 'rsvp', label: 'RSVP’d to a game', done: m.rsvps > 0 },
      ], canceling: m.cancel_at_period_end === true })),
    checkouts: started.map(l => ({ id: l.id, name: l.full_name, email: l.email, phone: l.phone, at: l.checkout_started_at })) });
}

// The owner (or an admin) adds games without being a Captain. They post live (no review), skip the Captain caps, and the host is the admin's own account.
// Body: one game, or { games: [...] }. Each game: sport, startsAt (ISO), locationName, lat, lng, notes, capacity, subSpots, repeatWeeks (1 to 12). notify: true emails members about each first game.
async function createGames(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  let body; try { body = JSON.parse(await request.text()); } catch { body = {}; }
  const games = Array.isArray(body.games) ? body.games.slice(0, 40) : [body];
  const host = (await sql`SELECT a.id FROM captain_accounts a JOIN roster_signups r ON r.id = a.roster_signup_id WHERE r.is_admin = true ORDER BY a.id LIMIT 1`)[0];
  if (!host) return reply({ status: 'error', message: 'No admin account found. Mark yourself as an admin first.' }, 400);
  let posted = 0, skipped = 0; const errors = [];
  for (const g of games) {
    const v = validateEvent(g);
    if (!v.ok) { errors.push(v.error); continue; }
    const weeks = Math.min(Math.max(Number(g.repeatWeeks) || 1, 1), 12);
    for (let k = 0; k < weeks; k++) {
      const when = k === 0 ? v.value.startsAt : weeklyStart(v.value.startsAt, k).toISOString();
      const e = v.value;
      const rows = await sql`INSERT INTO events (created_by_account_id, sport, starts_at, location_name, lat, lng, notes, capacity, sub_spots, status, review_token_hash, approved_at)
        SELECT ${host.id}, ${e.sport}, ${when}, ${e.locationName}, ${e.lat}, ${e.lng}, ${e.notes}, ${e.capacity}, ${e.subSpots}, 'approved', ${sha256(newToken())}, now()
        WHERE NOT EXISTS (SELECT 1 FROM events WHERE sport = ${e.sport} AND starts_at = ${when} AND location_name = ${e.locationName} AND status IN ('pending', 'approved'))
        RETURNING id`;
      if (!rows[0]) { skipped++; continue; }
      posted++;
      if (k === 0 && body.notify === true) await notifyRealtime(sql, rows[0].id).catch(() => console.error('Realtime notify failed'));
    }
  }
  if (!posted && errors.length) return reply({ status: 'error', message: errors[0] }, 400);
  return reply({ status: 'ok', posted, skipped, errors });
}

export const adminRoutes = {
  'admin-today': ['GET', today],
  'admin-event-create': ['POST', createGames],
  'admin-events': ['GET', eventsList],
  'admin-chat-messages': ['GET', chatMessages], 'admin-chat-delete': ['DELETE', chatDelete], 'admin-chat-pin': ['PATCH', chatPin],
  'admin-link': ['POST', link], 'admin-verify': ['POST', verify], 'admin-members': ['GET', members], 'admin-leads': ['GET', leads], 'admin-lead-funnel': ['GET', leadFunnel], 'admin-lead-series-toggle': ['POST', leadSeriesToggle], 'admin-lead-emails': ['GET', leadEmails], 'admin-email-lead': ['POST', emailLead],
  'admin-badge': ['POST', badge], 'admin-set-admin': ['POST', setAdmin], 'admin-resend-setup': ['POST', resendSetupLink], 'admin-captain': ['POST', captain], 'admin-demo-load': ['POST', demoLoad], 'admin-demo-remove': ['POST', demoRemove], 'admin-logout': ['POST', logout],
};
