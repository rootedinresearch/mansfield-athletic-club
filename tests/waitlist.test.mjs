import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanWaitlist, summarize, INTERESTS } from '../lib/waitlist.mjs';

const ok = { name: ' Sam  ', email: 'Sam@Example.com ', zip: '76008', interest: 'womens', note: '  volleyball ' };

test('cleanWaitlist trims, lowercases the email and accepts the three interests', () => {
  assert.deepEqual(cleanWaitlist(ok), { name: 'Sam', email: 'sam@example.com', zip: '76008', interest: 'womens', note: 'volleyball' });
  for (const k of Object.keys(INTERESTS)) assert.equal(cleanWaitlist({ ...ok, interest: k }).interest, k);
});

test('cleanWaitlist rejects bad input', () => {
  assert.ok(cleanWaitlist({ ...ok, name: '' }).error);
  assert.ok(cleanWaitlist({ ...ok, email: 'nope' }).error);
  assert.ok(cleanWaitlist({ ...ok, zip: '7600' }).error);
  assert.ok(cleanWaitlist({ ...ok, zip: '76008-1' }).error);
  assert.ok(cleanWaitlist({ ...ok, interest: 'admin' }).error);
  assert.ok(cleanWaitlist({ ...ok, interest: '__proto__' }).error);
});

test('summarize counts by interest and ranks zips', () => {
  const s = summarize([{ interest: 'coed', zip: '76008' }, { interest: 'coed', zip: '76008' }, { interest: 'womens', zip: '76063' }]);
  assert.equal(s.total, 3);
  assert.deepEqual(s.byInterest, { coed: 2, womens: 1 });
  assert.deepEqual(s.topZips[0], { zip: '76008', n: 2 });
});
