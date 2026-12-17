// Member self-service: billing details, card update, cancel/resume, and email change.
// Everything acts on the signed-in member's own record only.
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { verifyPassword, normalizeEmail, sha256, DUMMY_HASH } from './auth.mjs';
import { issueEmailChangeToken } from './captain-accounts.mjs';
import { captainUpgradeRoutes } from './captain-upgrade-api.mjs';
import { loadBilling, setCancelAtPeriodEnd, createPortalSession, updateCustomerEmail } from './billing.mjs';
import { removeFutureRsvps } from './events-store.mjs';
import { REASONS, openCancellation, dropCancellation, markResumed, notifyOwnerOfCancel } from './cancellations.mjs';
import { profileRoutes } from './profile-api.mjs';
import { adminRoutes } from './admin-api.mjs';
import { homeRoutes } from './home-api.mjs';
import { waitlistRoutes } from './waitlist-api.mjs';
import { consentRoutes } from './consent-api.mjs';
import { leadRoutes } from './lead-api.mjs';
import { contactRoutes } from './contact-api.mjs';
import { chatRoutes } from './chat-api.mjs';
import { referralRoutes } from './referral-api.mjs';
import { magicRoutes } from './magic-api.mjs';
import { templateRoutes } from './template-api.mjs';
import { deleteRoutes } from './delete-api.mjs';
import { promoRoutes } from './promo-api.mjs';
import { mileProofRoutes } from './mile-proof-api.mjs';
import { sendCancelConfirm, sendEmailChangeConfirm, sendEmailChangedNotice } from './account-emails.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const sameOrigin = request => { const o = request.headers.get('origin'); return !o || o === new URL(request.url).origin; };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const first = name => String(name || 'Athlete').split(' ')[0];

const stripeIds = async (sql, memberId) => (await sql`SELECT stripe_customer_id, stripe_subscription_id FROM roster_signups WHERE id = ${memberId}`)[0] || {};

async function billing(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  let data = null;
  try { data = await loadBilling(await stripeIds(sqlc(), me.member_id)); } catch { console.error('Billing load failed'); }
  return reply({ status: 'ok', email: me.email, billing: data });
}

async function portal(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const ids = await stripeIds(sqlc(), me.member_id);
  let url = null;
  try { url = await createPortalSession(ids.stripe_customer_id, new URL(request.url).origin); } catch { console.error('Billing portal failed'); }
  return url ? reply({ status: 'ok', url }) : reply({ status: 'error', message: 'Card updates are not available right now. Email us and we will help.' }, 502);
}

// Stops renewal at the end of the paid period (access continues until then) and removes the member from
// sessions that start after that date. Terms: no refund after the first 14 days.
async function cancel(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const { confirm, reason, comment } = await readBody(request);
  if (confirm !== true) return reply({ status: 'error', message: 'Please confirm.' }, 400);
  const sql = sqlc();
  const ids = await stripeIds(sql, me.member_id);
  if (!ids.stripe_subscription_id) return reply({ status: 'error', message: 'No active subscription found. Email us and we will help.' }, 409);
  // Record first so the Stripe webhook that follows finds it and does not send a second set of emails.
  let cancelId = null;
  try { cancelId = await openCancellation(sql, { memberId: me.member_id, source: 'portal', reason, comment }); } catch { console.error('Cancellation record failed'); }
  const r = await setCancelAtPeriodEnd(ids.stripe_subscription_id, true);
  if (!r) { if (cancelId) await dropCancellation(sql, cancelId).catch(() => {}); return reply({ status: 'error', message: 'Could not cancel right now. Try again, or email us.' }, 502); }
  await sql`UPDATE roster_signups SET cancel_at_period_end = true, current_period_end = COALESCE(${r.periodEnd}::timestamptz, current_period_end) WHERE id = ${me.member_id}`;
  const removed = await removeFutureRsvps(sql, me.member_id, r.periodEnd);
  await sendCancelConfirm(me.email, { first: first(me.full_name), accessEnds: r.periodEnd, removed, portalLink: `${new URL(request.url).origin}/portal` }, process.env)
    .catch(() => console.error('Cancel email failed'));
  if (cancelId) {
    await sql`UPDATE membership_cancellations SET access_ends = ${r.periodEnd || null}::timestamptz WHERE id = ${cancelId}`.catch(() => {});
    await notifyOwnerOfCancel(sql, cancelId, process.env).catch(() => console.error('Owner cancel alert failed'));
  }
  return reply({ status: 'ok', accessEnds: r.periodEnd, removedFromSessions: removed });
}

async function resume(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const sql = sqlc();
  const ids = await stripeIds(sql, me.member_id);
  const r = ids.stripe_subscription_id ? await setCancelAtPeriodEnd(ids.stripe_subscription_id, false) : null;
  if (!r || r.status === 'canceled') return reply({ status: 'error', message: 'Could not restart renewal. Email us and we will help.' }, 502);
  await sql`UPDATE roster_signups SET cancel_at_period_end = false WHERE id = ${me.member_id}`;
  await markResumed(sql, me.member_id).catch(() => {});
  return reply({ status: 'ok' });
}

// Step 1: verify the password, then email a confirmation link to the NEW address. Nothing changes until it is used.
// Always answers the same way, so it cannot reveal which addresses already have accounts.
async function emailRequest(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const { email: raw, password } = await readBody(request);
  const email = normalizeEmail(raw);
  if (!EMAIL_RE.test(email) || email.length > 254) return reply({ status: 'error', message: 'Enter a valid email address.' }, 400);
  if (email === normalizeEmail(me.email)) return reply({ status: 'error', message: 'That is already your email.' }, 400);
  const sql = sqlc();
  const acct = (await sql`SELECT password_hash FROM captain_accounts WHERE id = ${me.account_id}`)[0];
  // Magic-link members have no password; their signed-in session plus the confirmation link to the new address is the proof.
  if (acct?.password_hash) {
    const ok = await verifyPassword(typeof password === 'string' ? password : '', acct.password_hash);
    if (!ok) return reply({ status: 'error', message: 'Your password is not correct.' }, 401);
  }
  const generic = reply({ status: 'ok', message: 'If that address can be used, a confirmation link is on its way to it. It works for 1 hour. Check your spam folder; it typically lands there.' });
  const taken = await sql`SELECT 1 FROM captain_accounts WHERE email = ${email} AND id <> ${me.account_id}`;
  if (taken[0]) return generic;
  try {
    const token = await issueEmailChangeToken(sql, me.account_id, email);
    if (!token) return reply({ status: 'error', message: 'Too many requests. Try again in an hour.' }, 429);
    await sendEmailChangeConfirm(email, { first: first(me.full_name), link: `${new URL(request.url).origin}/portal?token=${token}&mode=email` }, process.env);
  } catch { console.error('Email change request failed'); }
  return generic;
}

// Step 2 (button click on the confirm page, so mail scanners that prefetch links cannot trigger it):
// update Stripe's receipt email, then our login/roster email, and sign out all sessions.
async function emailConfirm(request) {
  const { token } = await readBody(request);
  if (typeof token !== 'string' || token.length < 20) return reply({ status: 'error', message: 'This link is invalid or has expired.' }, 400);
  const sql = sqlc();
  const hash = sha256(token);
  const t = (await sql`SELECT t.account_id, t.new_email, a.email AS old_email, a.roster_signup_id, r.full_name, r.stripe_customer_id
    FROM captain_tokens t JOIN captain_accounts a ON a.id = t.account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE t.token_hash = ${hash} AND t.purpose = 'change_email' AND t.used_at IS NULL AND t.expires_at > now()`)[0];
  if (!t?.new_email) return reply({ status: 'error', message: 'This link is invalid or has expired.' }, 400);
  // Login/roster change first (it can fail with 409); Stripe's receipt email is updated only after that succeeds.
  const taken = await sql`SELECT 1 FROM captain_accounts WHERE email = ${t.new_email} AND id <> ${t.account_id} LIMIT 1`;
  if (taken[0]) return reply({ status: 'error', message: 'That email is already used by another account.' }, 409);
  const used = await sql`UPDATE captain_tokens SET used_at = now() WHERE token_hash = ${hash} AND used_at IS NULL RETURNING account_id`;
  if (!used[0]) return reply({ status: 'error', message: 'This link is invalid or has expired.' }, 400);
  try {
    const writes = [
      sql`UPDATE captain_accounts SET email = ${t.new_email} WHERE id = ${t.account_id}`,
      sql`UPDATE roster_signups SET email = ${t.new_email} WHERE id = ${t.roster_signup_id}`,
      sql`DELETE FROM captain_sessions WHERE account_id = ${t.account_id}`,
    ];
    if (typeof sql.transaction === 'function') await sql.transaction(writes); else for (const w of writes) await w;
  } catch { return reply({ status: 'error', message: 'That email is already used by another account.' }, 409); }
  if (t.stripe_customer_id) await updateCustomerEmail(t.stripe_customer_id, t.new_email).catch(() => console.error('Stripe receipt email update failed'));
  await sendEmailChangedNotice(t.old_email, { first: first(t.full_name), newEmail: t.new_email }, process.env).catch(() => console.error('Email changed notice failed'));
  return reply({ status: 'ok', email: t.new_email });
}

const routes = {
  billing: ['GET', billing], portal: ['POST', portal], cancel: ['POST', cancel], resume: ['POST', resume],
  'email-request': ['POST', emailRequest], 'email-confirm': ['POST', emailConfirm],
  ...profileRoutes, ...adminRoutes, ...homeRoutes, ...waitlistRoutes, ...consentRoutes, ...leadRoutes, ...contactRoutes, ...chatRoutes, ...referralRoutes, ...magicRoutes, ...templateRoutes, ...deleteRoutes, ...promoRoutes, ...captainUpgradeRoutes, ...mileProofRoutes,
};

export async function handle(request) {
  const route = routes[new URL(request.url).searchParams.get('action')];
  if (!route) return reply({ status: 'error', message: 'Not found.' }, 404);
  if (request.method !== route[0]) return new Response(null, { status: 405, headers: { Allow: route[0] } });
  if (route[0] !== 'GET' && !sameOrigin(request)) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  if (!process.env.DATABASE_URL) return reply({ status: 'error', message: 'Not available.' }, 503);
  try { return await route[1](request); }
  catch { console.error('Account request failed'); return reply({ status: 'error', message: 'Something went wrong.' }, 500); }
}
