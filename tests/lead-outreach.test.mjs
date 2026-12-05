import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultLeadEmail, cleanLeadEmail, MAX_SUBJECT, MAX_BODY } from '../lib/lead-outreach.mjs';

test('default lead email uses the first name and the join link', () => {
  const m = defaultLeadEmail({ name: 'Malik Mourad', origin: 'https://x.test' });
  assert.match(m.text, /^Hi Malik,/);
  assert.match(m.text, /https:\/\/x\.test\/join/);
  assert.equal(defaultLeadEmail({ name: '', origin: 'https://x.test' }).text.startsWith('Hi there,'), true);
});

test('cleanLeadEmail needs a subject and message, strips header injection, caps length', () => {
  assert.equal(cleanLeadEmail({ subject: '', text: 'hi' }).error, 'Add a subject.');
  assert.equal(cleanLeadEmail({ subject: 'hi', text: '  ' }).error, 'Add a message.');
  assert.equal(cleanLeadEmail({ subject: 'a\r\nBcc: x@y.com', text: 'hi' }).subject, 'a Bcc: x@y.com');
  assert.ok(cleanLeadEmail({ subject: 'x'.repeat(MAX_SUBJECT + 1), text: 'hi' }).error);
  assert.ok(cleanLeadEmail({ subject: 'hi', text: 'x'.repeat(MAX_BODY + 1) }).error);
  assert.deepEqual(cleanLeadEmail({ subject: ' Hi ', text: 'Body\r\nline' }), { subject: 'Hi', text: 'Body\nline' });
});

