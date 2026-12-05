import test from 'node:test';
import assert from 'node:assert/strict';
import { runSetupReminders, resendSetup } from '../lib/setup-reminders.mjs';
import { reminderEmail } from '../lib/captain-email.mjs';

// Tiny fake of the neon tagged template: routes by the SQL text.
function fakeSql(handlers, log) {
  return async (strings, ...vals) => {
    const q = strings.join('?'); log.push({ q, vals });
    for (const [needle, fn] of handlers) if (q.includes(needle)) return fn(vals, q);
    return [];
  };
}
const env = { SITE_URL: 'https://club.test', AGENTMAIL_API_KEY_MAC: 'k', AGENTMAIL_INBOX_ID: 'x@agentmail.to' };
const okFetch = sent => async (url, opts) => { sent.push(JSON.parse(opts.body)); return new Response('{}', { status: 200 }); };

test('reminder email links to a fresh setup link and mentions Captains', () => {
  const m = reminderEmail({ name: 'Sam Reed', link: 'https://club.test/portal?token=abc&mode=set' });
  assert.match(m.subject, /Finish setting up/);
  assert.match(m.text, /Sam/); assert.match(m.text, /token=abc/); assert.match(m.text, /Captains/);
});

test('daily run sends due reminders once and claims before sending', async () => {
  const log = [], sent = [];
  const sql = fakeSql([
    ['FROM captain_accounts a JOIN roster_signups r', () => [{ id: 5, email: 'a@club.com', setup_reminders: 0, full_name: 'Al Jones' }]],
    ['UPDATE captain_accounts SET setup_reminders = setup_reminders + 1', () => [{ id: 5 }]],
    ['INSERT INTO captain_tokens', () => []],
  ], log);
  const n = await runSetupReminders(sql, env, okFetch(sent));
  assert.equal(n, 1);
  assert.ok(log.findIndex(l => l.q.includes('setup_reminders + 1')) < log.findIndex(l => l.q.includes('INSERT INTO captain_tokens')));
  assert.deepEqual(sent[0].to, ['a@club.com']);
});

test('a lost claim sends nothing, and a failed send releases the claim for tomorrow', async () => {
  const log = [], sent = [];
  const lost = fakeSql([['FROM captain_accounts a JOIN', () => [{ id: 5, email: 'a@club.com', setup_reminders: 0, full_name: 'Al' }]], ['setup_reminders + 1', () => []]], log);
  assert.equal(await runSetupReminders(lost, env, okFetch(sent)), 0); assert.equal(sent.length, 0);
  const log2 = [];
  const failing = fakeSql([['FROM captain_accounts a JOIN', () => [{ id: 5, email: 'a@club.com', setup_reminders: 1, full_name: 'Al' }]], ['setup_reminders + 1', () => [{ id: 5 }]]], log2);
  assert.equal(await runSetupReminders(failing, env, async () => new Response('no', { status: 500 })), 0);
  assert.ok(log2.some(l => l.q.includes('SET setup_reminders = ?') && l.vals[0] === 1));
});

test('owner resend: not paid, already set up and just-sent are refused; otherwise sends', async () => {
  const sent = [];
  const none = fakeSql([['FROM roster_signups WHERE id', () => []]], []);
  assert.deepEqual(await resendSetup(none, 9, env, okFetch(sent)), { ok: false, reason: 'none' });
  const member = [['FROM roster_signups WHERE id', () => [{ id: 9, full_name: 'Bo Lee', email: 'Bo@Club.com' }]]];
  const done = fakeSql([...member, ['INSERT INTO captain_accounts', () => [{ id: 3, has_password: true, recent: false }]]], []);
  assert.deepEqual(await resendSetup(done, 9, env, okFetch(sent)), { ok: false, reason: 'none' });
  const recent = fakeSql([...member, ['INSERT INTO captain_accounts', () => [{ id: 3, has_password: false, recent: true }]]], []);
  assert.deepEqual(await resendSetup(recent, 9, env, okFetch(sent)), { ok: false, reason: 'recent' });
  const fresh = fakeSql([...member, ['INSERT INTO captain_accounts', () => [{ id: 3, has_password: false, recent: false }]]], []);
  assert.deepEqual(await resendSetup(fresh, 9, env, okFetch(sent)), { ok: true });
  assert.deepEqual(sent[0].to, ['bo@club.com']);
});

test('portal password fields get a show/hide eye', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../portal.html', import.meta.url), 'utf8');
  assert.match(html, /querySelectorAll\('input\[type="password"\]'\)/);
  assert.match(html, /aria-label', 'Show password'/);
  const css = await readFile(new URL('../assets/portal.css', import.meta.url), 'utf8');
  assert.match(css, /\.pwwrap \.pweye/);
});
