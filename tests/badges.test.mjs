import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAvatar, publicMember, sortRoster, MAX_AVATAR_BYTES } from '../lib/profile.mjs';

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(50, 2)]);
const url = (type, buf) => `data:${type};base64,${buf.toString('base64')}`;

test('parseAvatar accepts real images and rejects spoofs, oversize and other types', () => {
  assert.equal(parseAvatar(url('image/jpeg', jpeg)).type, 'image/jpeg');
  assert.equal(parseAvatar(url('image/png', png)).type, 'image/png');
  assert.equal(parseAvatar(url('image/jpeg', png)), null, 'png bytes labelled jpeg');
  assert.equal(parseAvatar(url('image/svg+xml', jpeg)), null, 'svg is never accepted');
  assert.equal(parseAvatar(url('image/jpeg', Buffer.concat([jpeg, Buffer.alloc(MAX_AVATAR_BYTES)]))), null, 'too large');
  assert.equal(parseAvatar('not a data url'), null);
  assert.equal(parseAvatar(undefined), null);
});

test('public roster exposes only first name + last initial and flags, never contact details', () => {
  const m = publicMember({ full_name: 'Paul Daniel Rivera', email: 'p@x.com', phone: '555', public_slug: 'abc', captain_active: true, badge_verified_at: '2026-12-01', has_avatar: true });
  assert.deepEqual(m, { name: 'Paul R.', slug: 'abc', captain: true, badass: true, photo: true });
  assert.equal(JSON.stringify(m).includes('p@x.com'), false);
  assert.equal(publicMember({ full_name: 'Sam', public_slug: 's' }).badass, false);
});

test('roster order: captains, then badass, then A to Z', () => {
  const names = sortRoster([
    { name: 'Zed Z.', captain: false, badass: false }, { name: 'Amy A.', captain: false, badass: true },
    { name: 'Cal C.', captain: true, badass: false }, { name: 'Bo B.', captain: false, badass: false },
  ]).map(x => x.name);
  assert.deepEqual(names, ['Cal C.', 'Amy A.', 'Bo B.', 'Zed Z.']);
});

test('admin and profile routes require a session', async () => {
  process.env.DATABASE_URL = 'postgres://user:pw@localhost/none';
  const { handle } = await import('../lib/account-api.mjs');
  const call = (action, method = 'GET', body) => handle(new Request(`https://club.test/api/account?action=${action}`, { method, headers: { origin: 'https://club.test' }, body: body ? JSON.stringify(body) : undefined }));
  assert.equal((await call('admin-members')).status, 401);
  assert.equal((await call('admin-leads')).status, 401);
  assert.equal((await call('admin-captain', 'POST', { id: 1, on: true })).status, 401);
  assert.equal((await call('admin-lead-emails', 'GET')).status, 401);
  assert.equal((await call('admin-waitlist', 'GET')).status, 401);
  assert.equal((await call('admin-referrals', 'GET')).status, 401);
  assert.equal((await call('admin-events', 'GET')).status, 401);
  assert.equal((await call('admin-templates', 'GET')).status, 401);
  assert.equal((await call('admin-referral-codes', 'POST')).status, 401);
  assert.equal((await call('admin-resend-setup', 'POST')).status, 401);
  assert.equal((await call('admin-set-admin', 'POST', { id: 1, on: true })).status, 401);
  assert.equal((await call('admin-delete', 'POST', { kind: 'lead', id: 1 })).status, 401);
  assert.equal((await call('admin-template-save', 'POST')).status, 401);
  assert.equal((await call('admin-referral-retry', 'POST')).status, 401);
  assert.equal((await call('referrals', 'GET')).status, 401);
  assert.equal((await call('admin-badge', 'POST', { id: 1, on: true })).status, 401);
  assert.equal((await call('profile')).status, 401);
  assert.equal((await call('avatar-save', 'POST', { image: 'x' })).status, 401);
  assert.equal((await call('profile-public', 'POST', { show: true })).status, 401);
  assert.equal((await call('avatar&me=1')).status, 401);
  const cross = await handle(new Request('https://club.test/api/account?action=admin-badge', { method: 'POST', headers: { origin: 'https://evil.test' } }));
  assert.equal(cross.status, 403);
});

test('member photo view requires login', async () => {
  const { handle } = await import('../lib/account-api.mjs');
  const r = await handle(new Request('https://club.test/api/account?action=avatar&m=1&s=abc'));
  assert.equal(r.status, 401);
});
