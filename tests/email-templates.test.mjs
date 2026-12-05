import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, cleanTemplate, render, toHtml, loadTemplate } from '../lib/email-templates.mjs';

test('render fills known placeholders and blanks unknown ones', () => {
  assert.equal(render('Hi {{first}}, {{nope}}!', { first: 'Sam' }), 'Hi Sam, !');
});

test('defaults are valid templates and keep their required link', () => {
  for (const [key, t] of Object.entries(TEMPLATES)) assert.deepEqual(cleanTemplate(key, t.defaults), { subject: t.defaults.subject, text: t.defaults.text });
  assert.match(TEMPLATES['lead-followup'].defaults.text, /\{\{link\}\}/);
});

test('cleanTemplate rejects empty, unknown placeholders and a missing link', () => {
  assert.ok(cleanTemplate('nope', { subject: 'a', text: 'b' }).error);
  assert.ok(cleanTemplate('welcome', { subject: '', text: 'b' }).error);
  assert.ok(cleanTemplate('welcome', { subject: 'a', text: 'Hi {{password}}' }).error);
  assert.ok(cleanTemplate('lead-followup', { subject: 'a', text: 'Hi {{first}} no link' }).error);
  assert.ok(cleanTemplate('welcome', { subject: 'a', text: 'x'.repeat(5001) }).error);
});

test('toHtml escapes markup and links URLs', () => {
  const h = toHtml('<script>x</script>\n\nGo: https://example.com/a?b=1');
  assert.ok(!h.includes('<script>'));
  assert.match(h, /<a href="https:\/\/example\.com\/a\?b=1"/);
});

test('loadTemplate falls back to the default when there is no saved version or the database fails', async () => {
  const none = await loadTemplate(async () => [], 'welcome');
  assert.equal(none.custom, false);
  const broke = await loadTemplate(async () => { throw new Error('db'); }, 'lead-followup');
  assert.equal(broke.custom, false);
  const saved = await loadTemplate(async () => [{ subject: 'S', body_text: 'B', updated_at: 'now' }], 'welcome');
  assert.deepEqual({ s: saved.subject, t: saved.text, c: saved.custom }, { s: 'S', t: 'B', c: true });
});

test('the 10 referral invite wordings are all valid and carry the code', async () => {
  const { INVITE_OPTIONS } = await import('../lib/email-templates.mjs');
  assert.equal(INVITE_OPTIONS.length, 10);
  for (const o of INVITE_OPTIONS) {
    assert.deepEqual(cleanTemplate('referral-invite', o), { subject: o.subject, text: o.text });
    assert.match(o.subject + o.text, /\{\{code\}\}/);
  }
  assert.ok(cleanTemplate('referral-share', TEMPLATES['referral-share'].defaults).subject);
});

test('[label](url) becomes a clickable link, and the plain copy keeps the url', async () => {
  const { toPlain } = await import('../lib/email-templates.mjs');
  const h = toHtml('Go: [Share on Facebook](https://example.com/a?b=1&c=2)');
  assert.match(h, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2"[^>]*>Share on Facebook<\/a>/);
  assert.ok(!h.includes('>https://example.com'));
  assert.equal(toPlain('[Join](https://x.test/y)'), 'Join: https://x.test/y');
});

test('invite wordings use hyperlinks and the share links are built from the code', async () => {
  const { INVITE_OPTIONS, inviteLinks, render } = await import('../lib/email-templates.mjs');
  const l = inviteLinks({ origin: 'https://club.test', code: 'MAC-K7P2QX', first: 'Marcus' });
  assert.equal(l.link, 'https://club.test/join?ref=MAC-K7P2QX&utm_source=referral');
  assert.equal(l.share, 'https://club.test/share?ref=MAC-K7P2QX&n=Marcus');
  assert.match(l.fb, /^https:\/\/www\.facebook\.com\/sharer\/sharer\.php\?u=.*&quote=/);
  for (const o of INVITE_OPTIONS) {
    assert.match(o.text, /\[Share on Facebook\]\(\{\{fb\}\}\)/);
    assert.match(o.text, /10 free/);
    assert.ok(!/(^|\s)\{\{link\}\}(\s|$)/.test(o.text), 'no bare long url');
  }
  assert.ok(!render(INVITE_OPTIONS[0].text, { first: 'M', code: 'C', ...l }).includes('{{'));
});

test('a link on its own line becomes a button, and the lead follow-up has no raw pay link', () => {
  const h = toHtml('Hi\n\n[Claim your spot](https://x.test/api/pay?r=1)\n\nGreg');
  assert.match(h, /<a href="https:\/\/x\.test\/api\/pay\?r=1"[^>]*padding:12px 18px[^>]*>Claim your spot<\/a>/);
  const t = TEMPLATES['lead-followup'].defaults.text;
  assert.match(t, /\[Claim your spot\]\(\{\{link\}\}\)/);
  assert.ok(!/pay here/i.test(t));
});

test('member emails recruit Captains with a button', async () => {
  const { INVITE_OPTIONS } = await import('../lib/email-templates.mjs');
  const { welcomeEmail } = await import('../lib/welcome-email.mjs');
  for (const o of INVITE_OPTIONS) assert.match(o.text, /still looking for Captains[\s\S]*\[Become a Captain\]\(https:\/\/[^)]+\/portal\)/);
  const w = welcomeEmail({ name: 'Sam', deadline: 'x' });
  assert.match(w.text, /still looking for Captains/);
  assert.match(w.html, />Become a Captain<\/a>/);
});
