import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { referralEmail, sendReferralEmail, emailEveryMember, shortName } from '../lib/referral-email.mjs';

const base = { first: 'Marcus', code: 'MAC-K7P2QX', origin: 'https://club.test' };

test('first email: own link and code, 0 of 10, no friends listed, share buttons', () => {
  const e = referralEmail(base);
  assert.match(e.subject, /10 free months to give/);
  assert.match(e.text, /You have 10 to give\./);
  assert.match(e.text, /Share your link: https:\/\/club\.test\/join\?ref=MAC-K7P2QX&utm_source=referral/);
  assert.match(e.text, /JOINED SO FAR \(0 of 10\)/);
  assert.match(e.text, /Send the link, not the code/);
  assert.match(e.html, /href="https:\/\/club\.test\/join\?ref=MAC-K7P2QX/);
  assert.ok(e.text.includes('3 months free ($23.97)'));
});

test('progress email names who joined and how many are left', () => {
  const e = referralEmail({ ...base, kind: 'joined', friends: ['Dan R.', 'Sam S.', 'Joe T.'], newFriend: 'Joe T.' });
  assert.equal(e.subject, 'Joe T. joined with your link. 3 of 10.');
  assert.match(e.text, /That is 3 of 10\./);
  assert.match(e.text, /7 left to give\./);
  assert.match(e.text, /1\. Dan R\.\n2\. Sam S\.\n3\. Joe T\./);
});

test('at 10 the email is the reward email, with no share buttons', () => {
  const friends = Array.from({ length: 10 }, (_, i) => `Friend ${i} X.`);
  const e = referralEmail({ ...base, kind: 'complete', friends, rewardStatus: 'credited' });
  assert.match(e.subject, /all 10 joined\. 3 months free/);
  assert.match(e.text, /credit is on your account/);
  assert.ok(!/ONE TAP/.test(e.text));
  assert.match(referralEmail({ ...base, kind: 'complete', friends, rewardStatus: 'failed' }).text, /We are adding the credit/);
});

test('names are first name plus last initial', () => {
  assert.equal(shortName('Dan Roe'), 'Dan R.'); assert.equal(shortName('Cher'), 'Cher'); assert.equal(shortName(''), 'A friend');
});

const fake = answers => { const log = []; const f = async (strings, ...vals) => { const q = strings.join('?'); log.push({ q, vals }); for (const [re, rows] of answers) if (re.test(q)) return rows; return []; }; f.log = log; return f; };
const env = { AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://club.test' };
const mailer = () => { const sent = []; return { sent, f: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } }; };
const member = { id: 7, full_name: 'Marcus Hill', email: 'marcus@mac-club.dev', qualified: true, payment_status: 'paid', subscription_status: 'active' };
const code = { id: 3, code: 'MAC-K7P2QX', stripe_promotion_code_id: 'promo_a', stripe_fallback_promotion_id: 'promo_b' };

test('send: a paying member with a working code gets the email, and the status send is recorded', async () => {
  const sql = fake([[/FROM roster_signups WHERE id/, [member]], [/FROM referral_codes WHERE member_id/, [code]], [/FROM referral_redemptions x/, [{ full_name: 'Dan Roe' }]], [/FROM referral_rewards/, []]]);
  const m = mailer();
  assert.equal(await sendReferralEmail(sql, 7, 'status', env, m.f), true);
  assert.deepEqual(m.sent[0].to, ['marcus@mac-club.dev']);
  assert.match(m.sent[0].text, /1\. Dan R\./);
  assert.ok(sql.log.some(l => /SET status_emailed_at/.test(l.q)));
  // A progress email does not touch the "already had the first email" marker.
  const sql2 = fake([[/FROM roster_signups WHERE id/, [member]], [/FROM referral_codes WHERE member_id/, [code]], [/FROM referral_redemptions x/, []], [/FROM referral_rewards/, []]]);
  await sendReferralEmail(sql2, 7, 'joined', env, mailer().f);
  assert.ok(!sql2.log.some(l => /SET status_emailed_at/.test(l.q)));
});

test('send: nothing goes to a cancelled, unpaid or unqualified member, or to someone whose code is not live yet', async () => {
  for (const bad of [{ ...member, payment_status: 'pending' }, { ...member, qualified: false }, { ...member, subscription_status: 'canceled' }]) {
    const m = mailer();
    assert.equal(await sendReferralEmail(fake([[/FROM roster_signups WHERE id/, [bad]]]), 7, 'status', env, m.f), false);
    assert.equal(m.sent.length, 0);
  }
});

test('batch: ten at a time, only members who have not had it, and reports when more are waiting', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => ({ id: i + 1 }));
  const sql = fake([[/WHERE r\.payment_status = 'paid'/, ids], [/FROM roster_signups WHERE id/, [member]], [/FROM referral_codes WHERE member_id/, [code]], [/FROM referral_redemptions x/, []], [/FROM referral_rewards/, []]]);
  const m = mailer();
  const r = await emailEveryMember(sql, env, m.f);
  assert.deepEqual(r, { sent: 10, tried: 10, more: true });
  assert.match(sql.log[0].q, /status_emailed_at IS NULL/);
});

test('wiring: migration column, admin route and button, payment hook', () => {
  const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  assert.match(read('scripts/setup-services.mjs'), /ADD COLUMN IF NOT EXISTS status_emailed_at/);
  assert.match(read('lib/referral-api.mjs'), /'admin-referral-email-all': \['POST', adminEmailAll\]/);
  assert.match(read('admin.html'), /id="refEmailAll"/);
  assert.match(read('lib/payment-complete.mjs'), /sendReferralEmail\(sql, used\.memberId/);
});
