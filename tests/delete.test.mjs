import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteSignup } from '../lib/delete-api.mjs';

function fakeSql(row, log) {
  return async (strings) => {
    const q = strings.join('?'); log.push(q);
    if (q.includes('FROM roster_signups WHERE id')) return row ? [row] : [];
    if (q.includes('count(*)')) return [{ n: 2 }];
    return [];
  };
}
const paid = { id: 5, full_name: 'A B', email: 'a@b.co', payment_status: 'paid', stripe_subscription_id: 'sub_1', subscription_status: 'active' };
const lead = { id: 6, full_name: 'L L', email: 'l@l.co', payment_status: 'pending', stripe_subscription_id: null, subscription_status: null };

test('preview deletes nothing', async () => {
  const log = [];
  const r = await deleteSignup(fakeSql(lead, log), 6, { wantPaid: false });
  assert.equal(r.status, 200); assert.equal(r.body.preview.email, 'l@l.co');
  assert.ok(!log.some(q => q.includes('DELETE')));
});
test('lead deletes with confirm', async () => {
  const log = [];
  const r = await deleteSignup(fakeSql(lead, log), 6, { confirm: true, wantPaid: false });
  assert.equal(r.status, 200);
  assert.ok(log.some(q => q.includes('DELETE FROM roster_signups')));
});
test('active subscription is refused unless overridden', async () => {
  const log = [];
  const r = await deleteSignup(fakeSql(paid, log), 5, { confirm: true, wantPaid: true });
  assert.equal(r.status, 409); assert.equal(r.body.needsSubscriptionOk, true);
  assert.ok(!log.some(q => q.includes('DELETE')));
  const r2 = await deleteSignup(fakeSql(paid, []), 5, { confirm: true, ignoreSubscription: true, wantPaid: true });
  assert.equal(r2.status, 200);
});
test('kind mismatch and missing rows are rejected', async () => {
  assert.equal((await deleteSignup(fakeSql(paid, []), 5, { wantPaid: false })).status, 409);
  assert.equal((await deleteSignup(fakeSql(null, []), 9, { wantPaid: true })).status, 404);
});
