import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../assets/consent.js', import.meta.url), 'utf8');

function run({ stored = null, gpc = false } = {}) {
  const scripts = [], bars = [];
  const store = { 'mac-analytics-consent': stored };
  const document = {
    readyState: 'complete', head: { appendChild: s => scripts.push(s.src) }, body: { appendChild: b => bars.push(b) },
    createElement: () => ({ setAttribute() {}, addEventListener(_, fn) { this.click = fn; }, remove() { this.removed = true; }, style: {} }),
  };
  const window = {};
  const ctx = { window, document, navigator: { globalPrivacyControl: gpc }, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  ctx.dataLayer = []; vm.createContext(ctx);
  Object.assign(ctx, window); ctx.window = ctx; vm.runInContext(src, ctx);
  return { ctx, scripts, bars, store };
}

test('analytics and the Meta pixel load on page load, before any choice, and a notice is shown', () => {
  const { ctx, scripts, bars } = run();
  assert.ok(scripts.some(s => s.includes('googletagmanager.com/gtag/js?id=G-4NXZP3DL0R')));
  assert.ok(scripts.some(s => s.includes('connect.facebook.net')));
  assert.equal(ctx.macTrackingOptOut, false);
  assert.equal(bars.length, 1);
});

test('Opt out stops tracking and is remembered; Got it keeps tracking and hides the notice next time', () => {
  const a = run();
  a.bars[0].click({ target: { getAttribute: () => 'denied' } });
  assert.equal(a.store['mac-analytics-consent'], 'denied');
  assert.equal(a.ctx.macTrackingOptOut, true); assert.equal(a.ctx['ga-disable-G-4NXZP3DL0R'], true);
  const again = run({ stored: 'denied' });
  assert.equal(again.scripts.length, 0); assert.equal(again.bars.length, 0); assert.equal(again.ctx.macTrackingOptOut, true);
  const seen = run({ stored: 'seen' });
  assert.equal(seen.scripts.length, 2); assert.equal(seen.bars.length, 0);
});

test('Global Privacy Control is honored as an opt-out with no notice', () => {
  const g = run({ gpc: true });
  assert.equal(g.scripts.length, 0); assert.equal(g.bars.length, 0); assert.equal(g.ctx.macTrackingOptOut, true);
});
