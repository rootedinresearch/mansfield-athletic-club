import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createSignupHandler } from '../lib/signup-handler.mjs';

const payload = { name: 'Integration Test', phone: '202-555-0147', email: 'signup-test@example.com', competitions: 'Trail running', pageUrl: 'https://example.com/?private=omit', requestId: randomUUID(), rulesConfirmed: true };
function request(data = payload, origin = 'https://example.com') {
  return new Request('https://example.com/api/signup', { method: 'POST', headers: { origin }, body: JSON.stringify(data) });
}

test('signup requires validated input and an acknowledged database receipt', async () => {
  let calls = 0;
  const handler = createSignupHandler(async clean => {
    calls++;
    assert.equal(clean.pageUrl, 'https://example.com/');
    assert.equal(clean.email, payload.email);
    assert.equal(clean.requestId, payload.requestId);
    return 42;
  });
  assert.equal((await handler(new Request('https://example.com/api/signup'))).status, 405);
  assert.equal((await handler(request(payload, 'https://other.example'))).status, 403);
  assert.equal((await handler(request({ name: 'Missing fields' }))).status, 400);
  for (const bad of [{ ...payload, requestId: 'invalid' }, { ...payload, rulesConfirmed: false }, { ...payload, email: 'invalid' }]) {
    assert.equal((await handler(request(bad))).status, 400);
  }
  assert.equal(calls, 0);
  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', receipt: '42' });
  for (const save of [async () => null, async () => { throw new Error('Private connection info'); }]) {
    const failure = await createSignupHandler(save)(request());
    assert.equal(failure.status, 503);
    assert.doesNotMatch(await failure.text(), /Private connection info/);
  }
});

test('SQL parameterization, deduplication and build schema are present', async () => {
  const api = await readFile(new URL('../api/signup.mjs', import.meta.url), 'utf8');
  assert.match(api, /sql`/);
  assert.match(api, /ON CONFLICT \(request_id\)/);
  assert.match(api, /RETURNING id/);
  assert.doesNotMatch(api, /script.google|agentmail|console.log/);
  const setup = await readFile(new URL('../scripts/setup-services.mjs', import.meta.url), 'utf8');
  assert.match(setup, /request_id UUID NOT NULL UNIQUE/);
  assert.match(setup, /client_id: clientId/);
});

test('form retains inputs and submission ID on failure, confirms only success', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /data-carousel-pause|Pause slideshow|no-cors/);
  const code = html.slice(html.indexOf('let rosterRequestId'), html.indexOf('function copyVerificationText'));
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: true, checked: true, textContent: '', classList: { add() {}, remove() {} } });
    return elements.get(id);
  }
  el('fullName').value = 'Integration Test'; el('mobileNumber').value = payload.phone; el('emailAddress').value = payload.email;
  const button = { textContent: 'Claim', disabled: false };
  let succeeded = false;
  const attempts = [];
  const context = vm.createContext({ crypto: { randomUUID }, document: { getElementById: el }, selectedSportTags: new Set(['Running']), utmSource: 'test', urlParams: new URLSearchParams(), window: { location: { origin: 'https://example.com', pathname: '/' } }, adStats: { clicks: 0, leads: [] }, saveAdStats() {}, updateAdStatsUI() {}, fetch: async (url, options) => {
    assert.equal(url, '/api/signup'); attempts.push(JSON.parse(options.body));
    return { ok: succeeded, json: async () => succeeded ? { status: 'ok', receipt: '42' } : { status: 'error', message: 'Database write failed' } };
  } });
  vm.runInContext(code, context);
  const event = { preventDefault() {}, target: { querySelector: () => button } };
  await context.submitRosterForm(event);
  assert.equal(el('rosterError').hidden, false);
  assert.equal(el('fullName').value, 'Integration Test');
  assert.equal(context.adStats.leads.length, 0);
  assert.equal(button.disabled, false);
  assert.equal(el('confirmedName').textContent, '');
  succeeded = true;
  await context.submitRosterForm(event);
  assert.equal(attempts[0].requestId, attempts[1].requestId);
  assert.equal(attempts[1].rulesConfirmed, true);
  assert.equal(el('rosterError').hidden, true);
  assert.equal(el('confirmedName').textContent, 'Integration');
  assert.equal(context.adStats.leads.length, 1);
});
