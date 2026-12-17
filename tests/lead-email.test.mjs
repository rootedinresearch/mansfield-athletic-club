import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { quizAnswerLines } from '../lib/qualify.mjs';

test('owner lead email lists every quiz answer in plain words', async () => {
  const lines = quizAnswerLines({ gender: 'male', age: '60s+', zip: '76063', athlete: 'yes', mile: 'no', trial: 'no' });
  assert.equal(lines.length, 6);
  assert.equal(lines[0], 'Select your gender. Male');
  assert.equal(lines[1], 'How old are you? 60s or older');
  assert.equal(lines[2], 'What is your zip code? 76063');
  assert.equal(lines[4], 'Can you run a 13-minute mile? No');
  assert.match(quizAnswerLines({})[1], /not answered$/);
  const signup = await readFile(new URL('../api/signup.mjs', import.meta.url), 'utf8');
  assert.match(signup, /Quiz answers:/);
  assert.match(signup, /quizAnswerLines\(entry\.quizAnswers\)/);
});

test('early quiz-lead alert includes every quiz answer', async () => {
  const { leadAlertText, cleanQuizLead } = await import('../lib/lead-api.mjs');
  const { QUIZ } = await import('../lib/qualify.mjs');
  const quiz = { gender: 'male', age: '40s', zip: '76063', athlete: 'yes', mile: 'no', trial: 'yes' };
  const c = cleanQuizLead({ requestId: '11111111-1111-4111-8111-111111111111', name: 'James C', email: 'j@real.test', quiz, scheduleDelivery: 'email', utmSource: 'facebook' });
  const text = leadAlertText(c.lead);
  assert.match(text, /Quiz answers:/);
  for (const q of QUIZ) assert.ok(text.includes(q.question), q.id);
  assert.match(text, /Meets full profile:/);
  assert.match(text, /Source: facebook/);
});
