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
