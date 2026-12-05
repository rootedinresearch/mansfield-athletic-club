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
