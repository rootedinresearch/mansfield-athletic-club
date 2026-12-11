import test from 'node:test';
import assert from 'node:assert/strict';
import { REASONS, cleanReason, openCancellation, ownerCancelEmail, notifyOwnerOfCancel, handleStripeCancel } from '../lib/cancellations.mjs';
import { readFileSync } from 'node:fs';

// Fake tagged-template sql: records statements, answers by pattern.
function fakeSql(answers = []) {
  const log = [];
  const f = (strings, ...vals) => {
    const q = strings.join('?'); log.push({ q, vals });
    const hit = answers.find(([re]) => re.test(q));
    return Promise.resolve(hit ? (typeof hit[1] === 'function' ? hit[1](vals) : hit[1]) : []);
  };
  f.log = log; return f;
}
const env = { OWNER_ALERT_EMAIL: 'owner@example.org', AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://x.test' };
const mailFetch = sent => async (url, opt) => { sent.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200, json: async () => ({}) }; };

test('cleanReason accepts only known keys, trims and caps the comment', () => {
  assert.equal(cleanReason('too_expensive', ' hi  there ').comment, 'hi there');
  assert.equal(cleanReason('constructor').reason, null);
  assert.equal(cleanReason('other', 'x'.repeat(900)).comment.length, 500);
  assert.ok(REASONS.no_answer);
});

test('openCancellation returns the id when new and null when one is already open', async () => {
  assert.equal(await openCancellation(fakeSql([[/INSERT INTO membership_cancellations/, [{ id: 7 }]]]), { memberId: 1, source: 'portal', reason: 'moving' }), 7);
  const sql = fakeSql([[/INSERT INTO membership_cancellations/, []]]);
  assert.equal(await openCancellation(sql, { memberId: 1, source: 'stripe', reason: 'moving' }), null);
  assert.ok(sql.log.some(l => /UPDATE membership_cancellations SET reason/.test(l.q)));
});

test('owner cancel email shows reason, comment, test tag and tally; escapes html', () => {
  const m = { full_name: 'A <b>Guy', email: 'a@b.c', billing_period: 'monthly', club_captain: true, environment: 'sandbox', reason: 'too_far', comment: '<script>', source: 'portal', access_ends: '2026-12-31T12:00:00Z' };
  const e = ownerCancelEmail(m, [{ label: 'Too far away', n: 3 }]);
  assert.match(e.subject, /^\[TEST\] Cancellation: A <b>Guy \(Monthly \+ Club Captain\)/);
  assert.match(e.text, /Reason: Too far away/); assert.match(e.text, /Too far away: 3/);
  assert.ok(!e.html.includes('<script>') && e.html.includes('&lt;script&gt;'));
});

test('owner is alerted once; a lost claim sends nothing', async () => {
  const sent = [];
  const member = { full_name: 'Al', email: 'a@b.c', billing_period: 'annual', club_captain: false, environment: 'production', reason: null, source: 'stripe', access_ends: null };
  const sql = fakeSql([[/owner_notified_at = now\(\)/, [{ member_id: 1 }]], [/FROM membership_cancellations c JOIN roster_signups/, [member]], [/GROUP BY 1/, []]]);
  assert.equal((await notifyOwnerOfCancel(sql, 5, env, mailFetch(sent))).sent, true);
  assert.equal(sent.length, 1); assert.deepEqual(sent[0].body.to, ['owner@example.org']);
  const lost = fakeSql([[/owner_notified_at = now\(\)/, []]]);
  assert.equal((await notifyOwnerOfCancel(lost, 5, env, mailFetch(sent))).sent, false);
  assert.equal(sent.length, 1);
  const claimQ = sql.log.find(l => /SET owner_notified_at = now\(\)/.test(l.q)).q;
  assert.match(claimQ, /interval '24 hours'/, 'per-member throttle');
});

test('Stripe-side cancel emails the member and the owner once; portal-recorded cancel sends nothing', async () => {
  const sent = [];
  const sql = fakeSql([[/INSERT INTO membership_cancellations/, [{ id: 9 }]], [/SET member_notified_at = now\(\)/, [{ id: 9 }]], [/SELECT full_name, email FROM roster_signups/, [{ full_name: 'Bo Lee', email: 'bo@real.org' }]],
    [/owner_notified_at = now\(\)/, [{ member_id: 1 }]], [/FROM membership_cancellations c JOIN roster_signups/, [{ full_name: 'Bo Lee', email: 'bo@real.org', billing_period: 'monthly', environment: 'production', source: 'stripe' }]]]);
  await handleStripeCancel(sql, 1, { accessEnds: '2026-12-31T00:00:00Z' }, env, mailFetch(sent));
  const tos = sent.map(s => JSON.stringify(s.body.to));
  assert.ok(tos.some(t => t.includes('bo@real.org')), 'member confirmation');
  assert.ok(tos.some(t => t.includes('owner@example.org')), 'owner alert');
  const none = []; const sql2 = fakeSql([[/INSERT INTO membership_cancellations/, []]]);
  assert.equal((await handleStripeCancel(sql2, 1, {}, env, mailFetch(none))).created, false);
  assert.equal(none.length, 0);
});

test('terms and cancel page say portal cancellation with access to the end of the billing period; privacy page exists and is linked', () => {
  const r = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const f of ['terms.html', 'cancel.html']) assert.match(r(f), /member portal/i);
  assert.match(r('terms.html'), /2026-12-11-v11/);
  assert.match(r('privacy.html'), /Privacy Policy/);
  for (const f of ['index', 'about', 'cancel', 'contact', 'join', 'terms']) assert.match(r(f + '.html'), /href="\/privacy"/);
  assert.match(r('lib/billing.mjs'), /privacy_policy_url/);
});

test('owner alert is retried when the cancellation row exists but the earlier send failed', async () => {
  const sent = [];
  const sql = fakeSql([[/INSERT INTO membership_cancellations/, []], [/SELECT id, source, member_notified_at/, [{ id: 4, source: 'stripe', member_notified_at: '2026-12-01', owner_notified_at: null }]],
    [/SET owner_notified_at = now\(\)/, [{ member_id: 1 }]], [/FROM membership_cancellations c JOIN roster_signups/, [{ full_name: 'Bo', email: 'bo@real.org', billing_period: 'monthly', environment: 'production', source: 'stripe' }]]]);
  const r = await handleStripeCancel(sql, 1, {}, env, mailFetch(sent));
  assert.equal(r.created, false);
  assert.equal(sent.length, 1); assert.ok(JSON.stringify(sent[0].body.to).includes('owner@example.org'));
});

test('ended subscription email does not promise access; Stripe-side resume closes the row only for newer events', async () => {
  const { syncSubscription } = await import('../lib/subscription-sync.mjs');
  const sent = [];
  const mk = answers => fakeSql([[/UPDATE roster_signups SET/, [{ id: 1 }]], ...answers]);
  const canceled = { id: 'sub_1', status: 'canceled', cancel_at_period_end: false, items: { data: [{ current_period_end: 1798800000, price: {} }] } };
  const sql = mk([[/INSERT INTO membership_cancellations/, [{ id: 3 }]], [/SELECT full_name, email FROM roster_signups/, [{ full_name: 'Bo Lee', email: 'bo@real.org' }]]]);
  const realFetch = globalThis.fetch; globalThis.fetch = mailFetch(sent);
  try { await syncSubscription(sql, canceled, env); } finally { globalThis.fetch = realFetch; }
  const ins = sql.log.find(l => /INSERT INTO membership_cancellations/.test(l.q));
  assert.equal(ins.vals[2], null, 'no access end for an ended subscription');
  const active = { id: 'sub_1', status: 'active', cancel_at_period_end: false, items: { data: [] } };
  const sql2 = mk([]);
  await syncSubscription(sql2, active, env, 1796145300);
  assert.ok(sql2.log.some(l => /SET resumed_at = now\(\)/.test(l.q) && /created_at < to_timestamp/.test(l.q)));
});

test('failed member email is unclaimed and thrown (webhook retries); portal-source rows get no member email from the webhook', async () => {
  const failFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const sql = fakeSql([[/INSERT INTO membership_cancellations/, [{ id: 9 }]], [/SELECT id, source, member_notified_at/, [{ id: 9, source: 'stripe', member_notified_at: null, owner_notified_at: '2026-12-01' }]],
    [/SET member_notified_at = now\(\)/, [{ id: 9 }]], [/SELECT full_name, email FROM roster_signups/, [{ full_name: 'Bo Lee', email: 'bo@real.org' }]]]);
  await assert.rejects(() => handleStripeCancel(sql, 1, {}, env, failFetch));
  assert.ok(sql.log.some(l => /SET member_notified_at = NULL/.test(l.q)), 'claim released so a redelivery retries');
  const sent = [];
  const sql2 = fakeSql([[/INSERT INTO membership_cancellations/, []], [/SELECT id, source, member_notified_at/, [{ id: 2, source: 'portal', member_notified_at: null, owner_notified_at: '2026-12-01' }]]]);
  await handleStripeCancel(sql2, 1, {}, env, mailFetch(sent));
  assert.equal(sent.length, 0);
});
