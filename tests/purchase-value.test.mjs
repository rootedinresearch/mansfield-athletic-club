import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseValue } from '../lib/stripe-checkout.mjs';

const s = (billing, captain, subtotal, total) => ({ metadata: { billing_period: billing, club_captain: String(captain) }, amount_subtotal: subtotal, amount_total: total });

test('value is the first full period price, never zero; chargedToday is the real charge', () => {
  assert.deepEqual(purchaseValue(s('monthly', false, 799, 799)), { value: 7.99, currency: 'USD', chargedToday: 7.99, plan: 'monthly' });
  assert.deepEqual(purchaseValue(s('monthly', false, 799, 0)), { value: 7.99, currency: 'USD', chargedToday: 0, plan: 'monthly' });
  assert.deepEqual(purchaseValue(s('monthly', true, 1499, 700)), { value: 14.99, currency: 'USD', chargedToday: 7, plan: 'monthly-captain' });
  assert.equal(purchaseValue(s('annual', false, 7999, 7999)).value, 79.99);
  assert.equal(purchaseValue(s('annual', true, 16399, 16399)).value, 163.99);
});

test('falls back to the plan table when Stripe omits amounts', () => {
  assert.equal(purchaseValue({ metadata: { billing_period: 'monthly', club_captain: 'true' } }).value, 14.99);
  assert.equal(purchaseValue({ metadata: { billing_period: 'annual', club_captain: 'false' } }).value, 79.99);
  assert.equal(purchaseValue({ metadata: {} }).value, 7.99);
});
