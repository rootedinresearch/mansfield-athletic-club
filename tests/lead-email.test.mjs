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
