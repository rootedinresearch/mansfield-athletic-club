import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import handler from '../api/signup.mjs';

const payload = { name: 'Integration Test', phone: '202-555-0147', email: 'signup-test@example.com', competitions: 'Trail running', pageUrl: 'https://example.com/?private=omit' };
function request(data = payload, origin = 'https://example.com') {
  return new Request('https://example.com/api/signup', { method: 'POST', headers: { origin }, body: JSON.stringify(data) });
}

test('signup relay validates requests and only confirms explicit Google success', async () => {
  const original = globalThis.fetch;
  try {
    let called = 0;
    globalThis.fetch = async (url, options) => {
      called++;
      assert.match(url, /^https:\/\/script.google.com\/macros\/s\//);
      assert.equal(options.redirect, 'follow');
      assert.equal(JSON.parse(options.body).pageUrl, 'https://example.com/');
      assert.equal(JSON.parse(options.body).email, payload.email);
      return Response.json({ status: 'ok' });
    };
    assert.equal((await handler.fetch(new Request('https://example.com/api/signup'))).status, 405);
    assert.equal((await handler.fetch(request(payload, 'https://other.example'))).status, 403);
    assert.equal((await handler.fetch(request({ name: 'Missing fields' }))).status, 400);
    assert.equal(called, 0);
    let response = await handler.fetch(request());
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'ok');
    globalThis.fetch = async () => new Response('Sign in', { status: 403 });
    response = await handler.fetch(request());
    assert.equal((await response.json()).code, 'GOOGLE_ACCESS');
    globalThis.fetch = async () => new Response('<html>Google login</html>');
    response = await handler.fetch(request());
    assert.equal((await response.json()).code, 'GOOGLE_DEPLOYMENT');
    globalThis.fetch = async () => Response.json({ status: 'error', message: 'Private spreadsheet detail' });
    response = await handler.fetch(request());
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /Private spreadsheet detail/);
    globalThis.fetch = async () => { throw new Error('timeout'); };
    response = await handler.fetch(request());
    assert.equal((await response.json()).code, 'GOOGLE_NETWORK');
  } finally { globalThis.fetch = original; }
});

test('form preserves entries on failure and shows confirmation only after verified write', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /data-carousel-pause|Pause slideshow|no-cors/);
  const code = html.slice(html.indexOf('async function submitRosterForm'), html.indexOf('function copyVerificationText'));
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: true, textContent: '', classes: new Set(), classList: { add() {}, remove() {} } });
    return elements.get(id);
  }
  el('fullName').value = 'Integration Test'; el('mobileNumber').value = payload.phone; el('emailAddress').value = payload.email;
  const button = { textContent: 'Claim', disabled: false };
  let succeeded = false;
  const context = vm.createContext({ document: { getElementById: el }, selectedSportTags: new Set(['Running']), utmSource: 'test', urlParams: new URLSearchParams(), window: { location: { origin: 'https://example.com', pathname: '/' } }, adStats: { clicks: 0, leads: [] }, saveAdStats() {}, updateAdStatsUI() {}, fetch: async url => { assert.equal(url, '/api/signup'); return { ok: succeeded, json: async () => succeeded ? { status: 'ok' } : { status: 'error', message: 'Google write failed' } }; } });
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
  assert.equal(el('rosterError').hidden, true);
  assert.equal(el('confirmedName').textContent, 'Integration');
  assert.equal(context.adStats.leads.length, 1);
});
