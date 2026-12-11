import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuizLead } from '../lib/lead-api.mjs';

const quiz = { gender: 'male', zip: '76063', athlete: 'yes', mile: 'yes', trial: 'yes' };
const ok = { name: '  Jake Mercer ', email: 'Jake@Email.com ', requestId: '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b', quiz, utmSource: 'facebook', pageUrl: 'https://x.test/join?a=1' };

test('cleanQuizLead trims, lowercases the email and keeps the quiz', () => {
  const { lead, error } = cleanQuizLead(ok);
  assert.equal(error, undefined);
  assert.equal(lead.name, 'Jake Mercer');
  assert.equal(lead.email, 'jake@email.com');
  assert.equal(lead.utmSource, 'facebook');
  assert.equal(lead.pageUrl, 'https://x.test/join');
  assert.equal(lead.quiz.qualified, true);
});

test('cleanQuizLead rejects missing name, bad email, bad request id and non-qualified quizzes', () => {
  assert.ok(cleanQuizLead({ ...ok, name: ' ' }).error);
  assert.ok(cleanQuizLead({ ...ok, email: 'nope' }).error);
  assert.ok(cleanQuizLead({ ...ok, requestId: 'abc' }).error);
  assert.ok(cleanQuizLead({ ...ok, quiz: { ...quiz, zip: '12' } }).error);
  assert.ok(cleanQuizLead(null).error);
});

test('cleanQuizLead defaults the source to direct', () => {
  assert.equal(cleanQuizLead({ ...ok, utmSource: '' }).lead.utmSource, 'direct');
});

test('schedule delivery defaults to email; text needs a phone number and consent', () => {
  assert.equal(cleanQuizLead(ok).lead.scheduleDelivery, 'email');
  assert.equal(cleanQuizLead(ok).lead.phone, '');
  assert.ok(cleanQuizLead({ ...ok, scheduleDelivery: 'text' }).error);
  assert.ok(cleanQuizLead({ ...ok, scheduleDelivery: 'both', phone: '8175550148' }).error);
  const t = cleanQuizLead({ ...ok, scheduleDelivery: 'both', phone: '(817) 555-0148', smsConsent: true }).lead;
  assert.equal(t.scheduleDelivery, 'both'); assert.equal(t.smsConsent, true); assert.equal(t.phone, '(817) 555-0148');
  assert.equal(cleanQuizLead({ ...ok, scheduleDelivery: 'carrier-pigeon' }).lead.scheduleDelivery, 'email');
});

test('texts are never selected without the consent box (server side)', async () => {
  assert.ok(cleanQuizLead({ ...ok, scheduleDelivery: 'text', phone: '8175550100', smsConsent: false }).error);
  assert.ok(cleanQuizLead({ ...ok, scheduleDelivery: 'both', phone: '8175550100' }).error);
  assert.equal(cleanQuizLead({ ...ok, scheduleDelivery: 'text', phone: '8175550100', smsConsent: true }).error, undefined);
});
