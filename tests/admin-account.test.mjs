import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerSession, ownerLinkSession } from '../lib/admin-api.mjs';
import { COOKIE_NAME } from '../lib/auth.mjs';

const req = cookie => new Request('https://example.com/api/account', { headers: cookie ? { cookie } : {} });
// Fake sql: owner_sessions never matches; captain_sessions matches only when isAdmin.
const fake = isAdmin => async (strings) => {
  const q = strings.join('?');
  if (q.includes('owner_sessions')) return [];
  if (q.includes('captain_sessions')) return q.includes('is_admin = true') && isAdmin ? [{ '?column?': 1 }] : [];
  return [];
};

test('an admin member session opens admin; a plain member session does not', async () => {
  assert.equal(await ownerSession(req(`${COOKIE_NAME}=tok`), fake(true)), true);
  assert.equal(await ownerSession(req(`${COOKIE_NAME}=tok`), fake(false)), false);
  assert.equal(await ownerSession(req(), fake(true)), false);
});
test('a member session never counts as the owner link session (only that one can grant admin)', async () => {
  assert.equal(await ownerLinkSession(req(`${COOKIE_NAME}=tok`), fake(true)), false);
});
