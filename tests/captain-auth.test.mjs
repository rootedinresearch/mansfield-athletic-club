import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, validPassword, DUMMY_HASH, parseCookies, sessionCookie, clearSessionCookie, sha256, newToken, normalizeEmail } from '../lib/auth.mjs';
import { subscriptionState } from '../lib/subscription-sync.mjs';
import { inviteEmail, resetEmail } from '../lib/captain-email.mjs';

test('password hashing verifies only the right password and salts uniquely', async () => {
  const h1 = await hashPassword('correct horse battery');
  const h2 = await hashPassword('correct horse battery');
  assert.notEqual(h1, h2);
  assert.equal(await verifyPassword('correct horse battery', h1), true);
  assert.equal(await verifyPassword('wrong password!!', h1), false);
  assert.equal(await verifyPassword('anything', DUMMY_HASH), false);
  assert.equal(await verifyPassword('anything', 'garbage'), false);
  assert.equal(await verifyPassword('anything', null), false);
});

test('password policy, token and cookie helpers', () => {
  assert.equal(validPassword('short'), false);
  assert.equal(validPassword('x'.repeat(10)), true);
  assert.equal(validPassword('x'.repeat(201)), false);
  assert.equal(validPassword(12345678901), false);
  assert.notEqual(newToken(), newToken());
  assert.equal(sha256('a').length, 64);
  assert.equal(normalizeEmail('  Greg@X.com '), 'greg@x.com');
  assert.deepEqual(parseCookies('a=1; mac_captain=tok%20x'), { a: '1', mac_captain: 'tok x' });
  const c = sessionCookie('abc');
  assert.match(c, /HttpOnly/); assert.match(c, /Secure/); assert.match(c, /SameSite=Lax/);
  assert.match(clearSessionCookie(), /Max-Age=0/);
});

test('subscription state: Captain access needs an active subscription that still has the Captain add-on', () => {
  const item = (product, lookup_key) => ({ price: { product, lookup_key } });
  const withCaptain = [item('mac_membership_live_v1'), item('mac_captain_live_v1', 'mac_captain_monthly_live_v1')];
  assert.deepEqual(subscriptionState({ status: 'active', items: { data: withCaptain } }), { status: 'active', captainActive: true, paymentStatus: 'paid' });
  assert.equal(subscriptionState({ status: 'active', items: { data: [item('mac_membership_live_v1')] } }).captainActive, false);
  assert.equal(subscriptionState({ status: 'past_due', items: { data: withCaptain } }).captainActive, false);
  assert.equal(subscriptionState({ status: 'past_due', items: { data: withCaptain } }).paymentStatus, 'past_due');
  assert.equal(subscriptionState({ status: 'canceled', items: { data: withCaptain } }).paymentStatus, 'canceled');
  assert.equal(subscriptionState({ status: 'trialing', items: { data: [item('mac_club_captain_v1')] } }).captainActive, true);
  assert.equal(subscriptionState({ status: 'incomplete', items: { data: withCaptain } }).paymentStatus, null);
});

test('captain emails carry the link and escape content', () => {
  const i = inviteEmail({ name: 'Greg <b>', link: 'https://x.test/captain?token=t&mode=set' });
  assert.match(i.text, /token=t&mode=set/);
  assert.ok(!i.html.includes('<b>'));
  assert.match(resetEmail({ link: 'https://x.test/r' }).subject, /Reset/);
});

import { inviteCaptain } from '../lib/captain-accounts.mjs';

// Minimal tagged-template fake: answers by statement shape and records releases of the invite claim.
function fakeSql(log) {
  return async (strings) => {
    const q = strings.join('?');
    log.push(q.replace(/\s+/g, ' ').trim());
    if (/UPDATE roster_signups SET captain_invited_at = now\(\)/.test(q)) return [{ id: 1 }];
    if (/INSERT INTO captain_accounts/.test(q)) return [{ id: 5 }];
    return [];
  };
}
const row = { id: 1, email: 'A@B.com', full_name: 'Cap Tain' };
const mailEnv = { AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://club.test' };

test('invite: success returns true and keeps the claim', async () => {
  const log = [];
  assert.equal(await inviteCaptain(fakeSql(log), row, mailEnv, async () => ({ ok: true })), true);
  assert.ok(!log.some(q => q.includes('captain_invited_at = NULL')));
});

test('invite: a failed send releases the claim and reports failure so the webhook retries', async () => {
  const log = [];
  assert.equal(await inviteCaptain(fakeSql(log), row, mailEnv, async () => ({ ok: false, status: 500 })), false);
  assert.ok(log.some(q => q.includes('captain_invited_at = NULL')));
});

test('invite: deliberately skipped sending (no mail key) releases the claim but does not force retries', async () => {
  const log = [];
  assert.equal(await inviteCaptain(fakeSql(log), row, { SITE_URL: 'https://club.test' }, async () => { throw new Error('no'); }), true);
  assert.ok(log.some(q => q.includes('captain_invited_at = NULL')));
});

import { recordCheckout } from '../lib/payment-complete.mjs';

// Records every statement with its bound values so we can assert on what was written.
function recordingSql(rowOverrides = {}) {
  const calls = [];
  const fn = async (strings, ...vals) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    calls.push({ q, vals });
    if (/^UPDATE roster_signups SET stripe_checkout_session_id/.test(q)) return [{ id: 9, full_name: 'A B', email: 'a@b.com', payment_status: 'paid', qualified: true, club_captain: rowOverrides.club_captain ?? false }];
    if (/welcome_emailed_at = now\(\)/.test(q) || /owner_notified_at = now\(\)/.test(q)) return [];
    return [];
  };
  fn.calls = calls;
  return fn;
}
const paidSession = metadata => ({ id: 'cs_1', client_reference_id: '9', status: 'complete', payment_status: 'paid', customer: 'cus_1', subscription: 'sub_1', metadata });

const activeSub = async id => ({ id, status: 'active', items: { data: [] } });
const canceledSub = async id => ({ id, status: 'canceled', items: { data: [] } });

test('Replaying an old completed session for a cancelled subscription does not restore access', async () => {
  const sql = recordingSql({ club_captain: true });
  const r = await recordCheckout(paidSession({ roster_signup_id: '9', club_captain: 'true' }), sql, canceledSub);
  assert.ok(!sql.calls.some(c => c.q.includes('captain_active = true')), 'no Captain re-activation');
  assert.ok(!sql.calls.some(c => c.q.includes('captain_invited_at')), 'no new invite');
  assert.ok(!sql.calls.some(c => c.q.includes('owner_notified_at')), 'no owner alert');
  assert.equal(r.retry, false);
});

test('A failed subscription lookup throws so Stripe/the page retries', async () => {
  await assert.rejects(recordCheckout(paidSession({ roster_signup_id: '9' }), recordingSql(), async () => null));
});

test('Captain access comes from what the Checkout Session sold, not the roster row', async () => {
  // Earlier base-only session (metadata false) completes after the signup was re-submitted with Captain selected.
  const sql = recordingSql({ club_captain: false });
  const r = await recordCheckout(paidSession({ roster_signup_id: '9', club_captain: 'false' }), sql, activeSub);
  const main = sql.calls[0];
  assert.ok(main.vals.includes(false), 'club_captain written as false from session metadata');
  assert.ok(!sql.calls.some(c => c.q.includes('captain_active = true')), 'Captain access not granted');
  assert.equal(r.clubCaptain, false);
});

test('A session that actually sold the add-on grants Captain access and invites', async () => {
  const sql = recordingSql({ club_captain: true });
  const r = await recordCheckout(paidSession({ roster_signup_id: '9', club_captain: 'true' }), sql, activeSub);
  assert.ok(sql.calls.some(c => c.q.includes('captain_active = true')));
  assert.ok(sql.calls.some(c => c.q.includes('captain_invited_at')));
  assert.equal(r.clubCaptain, true);
});

import { issueResetToken } from '../lib/captain-accounts.mjs';
test('reset token reservation is atomic: advisory lock + capped insert, null when over the limit', async () => {
  const seen = [];
  const sql = async strings => strings.join('?');
  sql.transaction = async qs => { seen.push(...(await Promise.all(qs))); return [[], []]; };
  assert.equal(await issueResetToken(sql, 4), null);
  assert.match(seen[0], /pg_advisory_xact_lock/);
  assert.match(seen[1], /WHERE \(SELECT count\(\*\) FROM captain_tokens/);
  const ok = async () => [{ token_hash: 'x' }];
  assert.equal(typeof await issueResetToken(ok, 4), 'string');
});
