import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanInquiry, inquiryEmail, sendInquiry } from '../lib/contact-api.mjs';

const good = { name: ' Sam  Smith ', email: 'Sam@Example.com', phone: '817-555-0100', gender: 'male', age: '40s', local: 'yes', athlete: 'yes', message: 'How does it work?', page: 'join' };

test('inquiry: validates name, email and message; keeps only known quiz-style answers', () => {
  const c = cleanInquiry(good);
  assert.deepEqual({ name: c.name, email: c.email, gender: c.gender, age: c.age, local: c.local, athlete: c.athlete }, { name: 'Sam Smith', email: 'sam@example.com', gender: 'male', age: '40s', local: 'yes', athlete: 'yes' });
  assert.match(cleanInquiry({ ...good, name: '' }).error, /name/i);
  assert.match(cleanInquiry({ ...good, email: 'nope' }).error, /email/i);
  assert.match(cleanInquiry({ ...good, message: '   ' }).error, /know/i);
  const odd = cleanInquiry({ ...good, gender: 'x', age: '70s', local: 'maybe' });
  assert.deepEqual({ g: odd.gender, a: odd.age, l: odd.local }, { g: '', a: '', l: '' });
});

test('inquiry email: goes to the club AgentMail inbox, replies go to the asker, HTML is escaped', async () => {
  let call;
  const env = { AGENTMAIL_API_KEY_MAC: 'k', AGENTMAIL_INBOX_ID: 'pickupgames@agentmail.to', VERCEL_ENV: 'production' };
  const r = await sendInquiry(cleanInquiry({ ...good, message: '<script>x</script> hi' }), env, async (url, o) => { call = { url, body: JSON.parse(o.body) }; return { ok: true }; });
  assert.equal(r.sent, true);
  assert.match(call.url, /inboxes\/pickupgames%40agentmail\.to\/messages\/send/);
  assert.deepEqual(call.body.to, ['pickupgames@agentmail.to']); assert.deepEqual(call.body.reply_to, ['sam@example.com']);
  assert.equal(call.body.subject, 'MAC question from Sam Smith');
  assert.doesNotMatch(call.body.html, /<script>/); assert.match(call.body.text, /Age: 40s/);
  await sendInquiry(cleanInquiry(good), { ...env, VERCEL_ENV: 'preview' }, async (_u, o) => { call = { body: JSON.parse(o.body) }; return { ok: true }; });
  assert.match(call.body.subject, /^\[TEST\] /);
  await sendInquiry(cleanInquiry(good), { ...env, CONTACT_INQUIRY_TO: 'a@x.com, b@x.com' }, async (_u, o) => { call = { body: JSON.parse(o.body) }; return { ok: true }; });
  assert.deepEqual(call.body.to, ['a@x.com', 'b@x.com']);
  assert.deepEqual(await sendInquiry(cleanInquiry(good), {}, () => { throw new Error('no'); }), { sent: false, skipped: true });
  await assert.rejects(sendInquiry(cleanInquiry(good), env, async () => ({ ok: false, status: 500 })), /AgentMail inquiry failed/);
  assert.ok(inquiryEmail(cleanInquiry(good)).text.includes('Reply to this email'));
});

test('public pages load the contact widget; email-sent pages tell people to check spam', async () => {
  for (const f of ['index', 'join', 'about', 'contact', 'waitlist', 'pickup-games-mansfield-tx']) {
    assert.match(await readFile(new URL(`../${f}.html`, import.meta.url), 'utf8'), /\/assets\/contact-widget\.js/, f);
  }
  const widget = await readFile(new URL('../assets/contact-widget.js', import.meta.url), 'utf8');
  assert.match(widget, /contact-inquiry/); assert.match(widget, /min-width:768px/); assert.match(widget, /insertBefore\(blk, footer\)/);
  for (const [f, re] of [['join.html', /spam folder/], ['index.html', /spam folder/], ['portal.html', /spam folder/], ['waitlist.html', /spam folder/], ['lib/magic-api.mjs', /spam folder/], ['lib/captain-api.mjs', /spam folder/], ['lib/account-api.mjs', /spam folder/]]) {
    assert.match(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'), re, f);
  }
});
