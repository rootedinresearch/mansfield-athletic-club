import test from 'node:test';
import assert from 'node:assert/strict';
import pay from '../api/pay.mjs';

test('pay link: rejects non-GET and malformed ids without touching Stripe or the database', async () => {
  const post = await pay.fetch(new Request('https://x.test/api/pay?r=abc', { method: 'POST' }));
  assert.equal(post.status, 405);
  const bad = await pay.fetch(new Request('https://x.test/api/pay?r=not-a-uuid'));
  assert.equal(bad.status, 303);
  assert.match(bad.headers.get('location'), /\/join\?checkout=cancel$/);
});
