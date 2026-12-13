import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsubToken, verifyUnsubToken, PREFS, digestAppliesToday } from '../lib/events-core.mjs';

const env = { EVENT_LINK_SECRET: 'test-secret-not-real' };

test('unsubscribe token verifies for the member it was made for', () => {
  const t = unsubToken(env, 'm-123');
  assert.equal(verifyUnsubToken(env, 'm-123', t), true);
});

test('unsubscribe token is rejected for another member, a tampered value, or no secret', () => {
  const t = unsubToken(env, 'm-123');
  assert.equal(verifyUnsubToken(env, 'm-124', t), false);
  assert.equal(verifyUnsubToken(env, 'm-123', t.slice(0, -2) + 'xx'), false);
  assert.equal(verifyUnsubToken(env, 'm-123', undefined), false);
  assert.equal(verifyUnsubToken({}, 'm-123', t), false);
});

test('"off" is a valid game-email preference and sends no digest', () => {
  assert.ok(PREFS.includes('off'));
  assert.equal(digestAppliesToday('off', new Date('2026-12-14T12:00:00Z')), false);
  assert.equal(digestAppliesToday('off', new Date('2026-12-07T12:00:00Z')), false);
});
