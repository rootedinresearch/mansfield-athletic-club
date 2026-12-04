import test from 'node:test';
import assert from 'node:assert/strict';
import { sendOwnerAlert, ownerAlertEmail } from '../lib/owner-alert.mjs';

const m = { full_name: 'Test <Guy>', email: 'a@b.com', phone: '817', billing_period: 'monthly', club_captain: true, qualified: true, environment: 'production' };

test('skips when no owner email configured', async () => {
  assert.deepEqual(await sendOwnerAlert(m, { AGENTMAIL_API_KEY_MAC: 'k' }, () => { throw new Error('no'); }), { sent: false, skipped: true });
});
test('sends to owner with details, escapes html', async () => {
  let body;
  const r = await sendOwnerAlert(m, { AGENTMAIL_API_KEY_MAC: 'k', OWNER_ALERT_EMAIL: 'me@x.com' }, async (_u, o) => { body = JSON.parse(o.body); return { ok: true }; });
  assert.equal(r.sent, true);
  assert.deepEqual(body.to, ['me@x.com']);
  assert.match(body.subject, /Monthly \+ Club Captain/);
  assert.ok(!body.html.includes('<Guy>'));
});
test('test environment is tagged', () => {
  assert.match(ownerAlertEmail({ ...m, environment: 'preview' }).subject, /^\[TEST\]/);
});
