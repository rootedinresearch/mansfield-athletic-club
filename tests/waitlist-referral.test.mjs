import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INVITE_OPTIONS, TEMPLATES, cleanTemplate, render, toHtml, plainText } from '../lib/email-templates.mjs';
const r = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('quiz "not a fit" screen has a waitlist form posting to the waitlist route', () => {
  const html = r('join.html');
  assert.match(html, /id="quizWl"/);
  assert.match(html, /action=waitlist-join/);
  for (const v of ['coed', 'womens', 'mens-other-area']) assert.match(html, new RegExp(`name="qwInterest" value="${v}"`));
});

test('referral emails use hyperlinks and the 10 free trials framing', () => {
  for (const o of INVITE_OPTIONS) {
    assert.deepEqual(cleanTemplate('referral-invite', o), { subject: o.subject, text: o.text });
    assert.match(o.text, /\]\(\{\{link\}\}\)/, o.label);
    assert.match(o.subject + o.text, /10/);
  }
  const text = render(INVITE_OPTIONS[0].text, { first: 'Sam', code: 'MAC-AAAAAA', link: 'https://x.test/join?ref=MAC-AAAAAA&utm_source=referral', share: 'https://x.test/share?ref=MAC-AAAAAA', fb: 'https://www.facebook.com/sharer/sharer.php?u=x' });
  const h = toHtml(text);
  assert.match(h, /<a href="https:\/\/x\.test\/join\?ref=MAC-AAAAAA&amp;utm_source=referral"[^>]*>Share your 10 free trials<\/a>/);
  assert.doesNotMatch(plainText(text), /\]\(/);
  assert.match(TEMPLATES['referral-share'].defaults.text, /promo code for 10 friends to use to get 1 month free/);
});

test('About page has no founder photo or name, and the schema has no founder', () => {
  for (const f of ['about.html', 'index.html', 'llms.txt']) assert.doesNotMatch(r(f), /Hladik|founder-greg/i);
  assert.doesNotMatch(r('index.html'), /"founder"/);
});

test('terms cover host-set minimum, arrival, waiver and referral rules', () => {
  const t = r('terms.html');
  assert.match(t, /host sets the minimum/i);
  assert.match(t, /two hours before the start time/i);
  assert.match(t, /arrive 10 minutes before/i);
  assert.match(t, /NEGLIGENCE/);
  assert.match(t, /Referral Program/);
});
