import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { magicRoutes, MAGIC_TTL_MINUTES } from '../lib/magic-api.mjs';
import { magicEmail, inviteEmail } from '../lib/captain-email.mjs';
import { issueLimitedToken, inviteCaptain } from '../lib/captain-accounts.mjs';
const r = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('magic routes are POST-only and expire in 15 minutes', () => {
  assert.equal(magicRoutes['magic-request'][0], 'POST');
  assert.equal(magicRoutes['magic-verify'][0], 'POST');
  assert.equal(MAGIC_TTL_MINUTES, 15);
});

test('request answers the same for a bad email without touching the database', async () => {
  process.env.DATABASE_URL = 'postgres://unused';
  const req = body => new Request('https://x.test/api/account?action=magic-request', { method: 'POST', body: JSON.stringify(body) });
  const a = await (await magicRoutes['magic-request'][1](req({ email: 'nope' }))).json();
  const b = await (await magicRoutes['magic-request'][1](req({}))).json();
  assert.equal(a.status, 'ok');
  assert.deepEqual(a, b);
});

test('verify rejects a missing or short token before touching the database', async () => {
  const res = await magicRoutes['magic-verify'][1](new Request('https://x.test/', { method: 'POST', body: JSON.stringify({ token: 'short' }) }));
  assert.equal(res.status, 400);
});

test('magic email carries the link, a Log me in button, and no password wording', () => {
  const m = magicEmail({ first: 'Sam', link: 'https://x.test/portal?token=abc&mode=magic' });
  assert.match(m.text, /mode=magic/);
  assert.match(m.html, />Log me in</);
  assert.match(m.text, /15 minutes/);
  const i = inviteEmail({ name: 'Sam Lee', link: 'https://x.test/p', captain: false });
  assert.doesNotMatch(i.text, /Set my password/);
  assert.match(i.text, /No password needed/);
});

test('issueLimitedToken enforces the hourly allowance', async () => {
  let allowed = true;
  const sql = async () => (allowed ? [{ token_hash: 'x' }] : []);
  assert.ok(await issueLimitedToken(sql, 1, 'magic_login', 15, 5));
  allowed = false;
  assert.equal(await issueLimitedToken(sql, 1, 'magic_login', 15, 5), null);
});

test('invite issues a magic_login token and emails a magic link', async () => {
  const sent = [];
  const sql = async (strings, ...v) => {
    const q = strings.join('?');
    if (/UPDATE roster_signups SET captain_invited_at = now\(\)/.test(q)) return [{ id: 1 }];
    if (/INSERT INTO captain_accounts/.test(q)) return [{ id: 5 }];
    if (/INSERT INTO captain_tokens/.test(q)) sent.push(v[2]);
    return [];
  };
  await inviteCaptain(sql, { id: 1, email: 'a@b.test', full_name: 'A B', club_captain: false }, { AGENTMAIL_API_KEY_MAC: 'k', WELCOME_EMAIL_DISABLED: '1' }, async () => ({ ok: true }));
  assert.ok(sent.includes('magic_login'));
});

test('portal login is email-first with magic link and a button-press sign-in', () => {
  const p = r('portal.html');
  assert.match(p, /id="magicForm"/);
  assert.match(p, /action=magic-request/);
  assert.match(p, /action=magic-verify/);
  assert.match(p, /id="magicGo"/);
  assert.match(p, /Use a password instead/);
  assert.doesNotMatch(r('join.html'), /Choose a password/);
});
