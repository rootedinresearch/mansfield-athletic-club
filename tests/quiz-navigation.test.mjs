import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('Back handler cannot be shadowed by its element; forward is single-step and timers cancel on Back', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(html, /id="quizBackButton" onclick="goBackQuiz\(\)"/);
  assert.doesNotMatch(html, /id="quizBack"|onclick="quizBack\(\)"/);
  const inputs = Array.from({ length: 6 }, (_, i) => ({ value: '', dataset: { question: `Question ${i + 1}`, quiz: i === 0 ? 'gender' : `q${i}`, ...(i === 0 ? { options: '[["male","Male"],["female","Female"]]' } : {}) } }));
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, { hidden: false, disabled: false, textContent: '', classList: { add() {}, remove() {}, contains() { return false; } }, appendChild() {}, querySelectorAll() { return []; }, focus() {}, scrollIntoView() {} });
    return elements.get(id);
  }
  let nextTimer = 0;
  const timers = new Map();
  const context = vm.createContext({ document: { getElementById: el, createElement: () => ({ dataset: {}, setAttribute() {}, appendChild() {} }), querySelectorAll: selector => selector === '[data-quiz]' ? inputs : [] }, setTimeout: fn => { timers.set(++nextTimer, fn); return nextTimer; }, clearTimeout: id => timers.delete(id), requestAnimationFrame: fn => fn() });
  const code = html.slice(html.indexOf('const QUIZ_INPUTS'), html.indexOf("        if (typeof document !== 'undefined' && document.addEventListener)"));
  vm.runInContext(code, context);
  const flush = () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); };
  const ans = () => (vm.runInContext('quizIndex', context) === 0 ? 'male' : 'yes');
  const advance = () => { context.answerQuiz(ans()); flush(); flush(); };
  context.renderQuiz();
  assert.equal(el('quizCounter').textContent, '1 / 6');
  assert.equal(el('quizBackButton').disabled, true);
  context.answerQuiz(ans()); context.answerQuiz(ans()); flush(); flush();
  assert.equal(el('quizCounter').textContent, '2 / 6', 'double tap must not skip a question');
  context.goBackQuiz();
  assert.equal(el('quizCounter').textContent, '1 / 6');
  assert.equal(inputs[0].value, 'male', 'Back preserves saved answers');
  advance();
  context.answerQuiz(ans()); context.goBackQuiz(); flush(); flush();
  assert.equal(el('quizCounter').textContent, '1 / 6', 'pending forward timer must not undo Back');
  for (let i = 0; i < 6; i++) advance();
  assert.equal(el('quizStage').hidden, true);
  assert.equal(el('quizPass').hidden, false);
  context.continueToContact();
  assert.equal(el('contactStep').hidden, false);
  context.restartQuiz();
  assert.equal(el('quizStage').hidden, false);
  assert.equal(el('contactStep').hidden, true);
  assert.equal(el('quizCounter').textContent, '1 / 6');
});
