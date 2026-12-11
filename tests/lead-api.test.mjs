import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuizLead } from '../lib/lead-api.mjs';

const quiz = { gender: 'male', age: '40s', local: 'yes', athlete: 'yes', mile: 'yes', commit: 'yes', afford: 'yes' };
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
  assert.ok(cleanQuizLead({ ...ok, quiz: { ...quiz, gender: 'female' } }).error);
  assert.ok(cleanQuizLead(null).error);
});

test('cleanQuizLead defaults the source to direct', () => {
  assert.equal(cleanQuizLead({ ...ok, utmSource: '' }).lead.utmSource, 'direct');
});
