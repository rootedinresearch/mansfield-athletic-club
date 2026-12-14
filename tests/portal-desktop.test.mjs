import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../portal.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../assets/portal.css', import.meta.url), 'utf8');

test('schedule has an Add a pickup game button: Captains go to the form, others get the upgrade panel', () => {
  assert.match(html, /id="addGame"/);
  assert.match(html, /id="hostPanel"/);
  assert.match(html, /addBtn\.onclick[\s\S]*?state\.captain[\s\S]*?showTab\('captain'\)/);
  assert.match(html, /action=captain-upgrade/);
  assert.match(html, /Adding games is for Club Captains/);
});

test('portal has a desktop layout: sidebar nav, two-column cards, two-column captain form', () => {
  assert.match(css, /@media\(min-width:1024px\)/);
  assert.match(css, /grid-template-columns:220px minmax\(0,1fr\)/);
  assert.match(css, /#eventForm\{display:grid/);
  assert.match(html, /class="fmap"/);
  assert.match(html, /class="fdetails"/);
});
