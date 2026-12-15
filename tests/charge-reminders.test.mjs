import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chargeReminderEmail, reminderDays, runChargeReminders, RENEWAL_NOTICE_DAYS, dollars } from '../lib/charge-reminders.mjs';

const env = { AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://example.test' };
const NOW = new Date('2026-12-14T15:00:00Z');

// Minimal tagged-template fake: routes by SQL text, records claims and sends.
function fakeSql({ trials = [], renewals = [], claimOk = true } = {}) {
  const log = [];
  const sql = (strings, ...vals) => {
    const q = strings.join('?');
    log.push(q.replace(/\s+/g, ' ').trim());
    if (/trial_ends_at IS NULL/.test(q)) return Promise.resolve([]);
    if (/subscription_status = 'trialing'/.test(q)) return Promise.resolve(trials);
    if (/billing_period = 'annual'/.test(q)) return Promise.resolve(renewals);
    if (/RETURNING id/.test(q)) return Promise.resolve(claimOk ? [{ id: 1 }] : []);
    return Promise.resolve([]);
  };
  sql.log = log;
  return sql;
}
const okFetch = sent => async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, json: async () => ({}) }; };

test('reminder lead time defaults to 3 days and clamps to 1-14', () => {
  assert.equal(reminderDays({}), 3);
  assert.equal(reminderDays({ CHARGE_REMINDER_DAYS: '5' }), 5);
  assert.equal(reminderDays({ CHARGE_REMINDER_DAYS: '0' }), 3);
  assert.equal(reminderDays({ CHARGE_REMINDER_DAYS: '99' }), 3);
  assert.equal(RENEWAL_NOTICE_DAYS, 7);
});

test('trial email states the date, the amount, and how to cancel', () => {
  const m = chargeReminderEmail({ kind: 'trial', first: 'Greg', chargeDate: '2026-12-17T15:00:00Z', amountCents: 799, plan: 'monthly', portalLink: 'https://example.test/portal' });
  assert.match(m.subject, /free trial ends Thursday, December 17/);
  assert.match(m.text, /\$7\.99 for the month/);
  assert.match(m.text, /Cancel in your portal before then and you pay nothing/);
  assert.match(m.html, /href="https:\/\/example\.test\/portal"/);
  assert.match(m.html, /#08080A/);
  assert.doesNotMatch(m.text + m.html, /ultimate(?! frisbee)/i);
});

test('renewal email is for the annual plan and names the amount', () => {
  const m = chargeReminderEmail({ kind: 'renewal', first: 'Greg', chargeDate: '2027-01-02T15:00:00Z', amountCents: 7999, plan: 'annual', portalLink: 'https://example.test/portal' });
  assert.match(m.subject, /renews Saturday, January 2/);
  assert.match(m.text, /\$79\.99 for the next year/);
});

test('missing amount never prints a bad price', () => {
  assert.equal(dollars(null), null);
  const m = chargeReminderEmail({ kind: 'trial', first: 'A', chargeDate: '2026-12-17T15:00:00Z', amountCents: null, plan: 'monthly', portalLink: 'x' });
  assert.doesNotMatch(m.text, /\$|NaN|undefined/);
});

test('sends one trial reminder and one renewal reminder, claiming each first', async () => {
  const sql = fakeSql({
    trials: [{ id: 1, email: 'a@real.test', full_name: 'Alex Smith', trial_ends_at: '2026-12-16T15:00:00Z', renewal_amount_cents: 799, billing_period: 'monthly' }],
    renewals: [{ id: 2, email: 'b@real.test', full_name: 'Ben Jones', current_period_end: '2026-12-20T15:00:00Z', renewal_amount_cents: 7999 }],
  });
  const sent = [];
  const n = await runChargeReminders(sql, env, okFetch(sent), NOW);
  assert.equal(n, 2);
  assert.match(JSON.stringify(sent[0].to), /a@real\.test/);
  assert.match(JSON.stringify(sent[1].to), /b@real\.test/);
  assert.deepEqual(sent.map(s => s.labels[0]), ['trial-reminder', 'renewal-reminder']);
  assert.match(sent[0].text, /^Your trial ends soon/);
  assert.ok(sql.log.some(q => /SET trial_reminded_at = now\(\) WHERE id = \? AND trial_reminded_at IS NULL/.test(q)));
  assert.ok(sql.log.some(q => /SET renewal_reminded_for = current_period_end/.test(q)));
});

test('a lost claim means nothing is sent', async () => {
  const sql = fakeSql({ claimOk: false, trials: [{ id: 1, email: 'a@real.test', full_name: 'A', trial_ends_at: '2026-12-16T15:00:00Z', renewal_amount_cents: 799, billing_period: 'monthly' }] });
  const sent = [];
  assert.equal(await runChargeReminders(sql, env, okFetch(sent), NOW), 0);
  assert.equal(sent.length, 0);
});

test('a failed send releases the claim so the next run retries', async () => {
  const sql = fakeSql({ trials: [{ id: 1, email: 'a@real.test', full_name: 'A', trial_ends_at: '2026-12-16T15:00:00Z', renewal_amount_cents: 799, billing_period: 'monthly' }] });
  const bad = async () => ({ ok: false, status: 500, json: async () => ({}) });
  assert.equal(await runChargeReminders(sql, env, bad, NOW), 0);
  assert.ok(sql.log.some(q => /SET trial_reminded_at = NULL/.test(q)));
});

test('queries skip canceled members, non-annual renewals and already-reminded rows', () => {
  const src = readFileSync(new URL('../lib/charge-reminders.mjs', import.meta.url), 'utf8');
  assert.match(src, /cancel_at_period_end = false/);
  assert.match(src, /trial_reminded_at IS NULL/);
  assert.match(src, /billing_period = 'annual'/);
  assert.match(src, /renewal_reminded_for IS DISTINCT FROM current_period_end/);
});

test('published text matches what the system does', () => {
  const terms = readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  const faq = readFileSync(new URL('../lib/faq.md', import.meta.url), 'utf8');
  assert.equal(reminderDays({}), 3);
  assert.match(terms, /We email you 3 days before the trial ends/);
  assert.match(terms, /renewal email 7 days before each renewal/);
  assert.match(faq, /We email you 3 days before the trial ends/);
});

test('cron runs charge reminders and the webhook syncs trial_will_end', () => {
  const api = readFileSync(new URL('../lib/events-api.mjs', import.meta.url), 'utf8');
  const hook = readFileSync(new URL('../api/stripe-webhook.mjs', import.meta.url), 'utf8');
  const mig = readFileSync(new URL('../scripts/setup-services.mjs', import.meta.url), 'utf8');
  assert.match(api, /runChargeReminders\(sqlc\(\)\)/);
  assert.match(hook, /customer\.subscription\.trial_will_end/);
  for (const c of ['trial_ends_at', 'renewal_amount_cents', 'trial_reminded_at', 'renewal_reminded_for']) assert.match(mig, new RegExp(c));
});
