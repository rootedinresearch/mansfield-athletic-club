import test from 'node:test';
import assert from 'node:assert/strict';
import { periodEnd, planSummary, shapeInvoice, loadBilling, setCancelAtPeriodEnd, createPortalSession, updateCustomerEmail } from '../lib/billing.mjs';
import { syncSubscription } from '../lib/subscription-sync.mjs';
import { removeFutureRsvps, releaseMemberFromFuture } from '../lib/events-store.mjs';
import { issueEmailChangeToken } from '../lib/captain-accounts.mjs';
import { cancelConfirmEmail, emailChangeConfirmEmail, emailChangedNoticeEmail } from '../lib/account-emails.mjs';
import { handle } from '../lib/account-api.mjs';

const env = { STRIPE_SECRET_KEY: 'sk_test_abc' };
const row = { stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' };
const END = 1798800000; // seconds
const sub = (extra = {}) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false,
  items: { data: [{ price: { unit_amount: 799, recurring: { interval: 'month' } }, quantity: 1, current_period_end: END }, { price: { unit_amount: 700, recurring: { interval: 'month' } }, quantity: 1 }] }, ...extra });

function stripeMock(routes) {
  const calls = [];
  const f = async (url, opt = {}) => {
    const u = new URL(url); const key = `${opt.method || 'GET'} ${u.pathname.replace('/v1/', '')}`;
    calls.push({ key, query: u.searchParams, body: opt.body ? new URLSearchParams(opt.body) : null, auth: opt.headers?.Authorization });
    const hit = routes[key];
    if (!hit) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: hit.ok !== false, status: hit.status || 200, json: async () => hit.body };
  };
  return { f, calls };
}

test('periodEnd reads either the subscription or its first item; planSummary totals the items', () => {
  assert.equal(periodEnd(sub()), new Date(END * 1000).toISOString());
  assert.equal(periodEnd({ current_period_end: END }), new Date(END * 1000).toISOString());
  assert.equal(periodEnd({}), null);
  assert.deepEqual(planSummary(sub()), { billingPeriod: 'monthly', amountCents: 1499 });
  assert.equal(planSummary({ items: { data: [{ price: { unit_amount: 7999, recurring: { interval: 'year' } }, quantity: 1 }] } }).billingPeriod, 'annual');
});

test('shapeInvoice only keeps https receipt links', () => {
  assert.equal(shapeInvoice({ id: 'in_1', created: 1, total: 799, amount_paid: 799, status: 'paid', hosted_invoice_url: 'https://invoice.stripe.com/i/x' }).url, 'https://invoice.stripe.com/i/x');
  assert.equal(shapeInvoice({ id: 'in_2', created: 1, total: 0, status: 'paid', hosted_invoice_url: 'javascript:alert(1)' }).url, null);
});

test('loadBilling: plan, next payment with amount, invoices without drafts, scoped to the member', async () => {
  const { f, calls } = stripeMock({
    'GET subscriptions/sub_1': { body: sub() },
    'GET invoices': { body: { data: [{ id: 'in_1', created: 100, total: 0, amount_paid: 0, status: 'paid', number: 'A-1', hosted_invoice_url: 'https://invoice.stripe.com/a' }, { id: 'in_2', created: 200, total: 799, status: 'draft' }] } },
    'POST invoices/create_preview': { body: { amount_due: 1499 } },
  });
  const b = await loadBilling(row, env, f);
  assert.equal(b.billingPeriod, 'monthly');
  assert.equal(b.amountCents, 1499);
  assert.equal(b.cancelAtPeriodEnd, false);
  assert.deepEqual(b.nextPayment, { date: new Date(END * 1000).toISOString(), amountCents: 1499 });
  assert.deepEqual(b.invoices.map(i => i.id), ['in_1']);
  assert.ok(calls.every(c => c.auth === 'Bearer sk_test_abc'));
  assert.equal(calls.find(c => c.key === 'GET invoices').query.get('customer'), 'cus_1');
});

test('loadBilling: scheduled cancel shows the end date and no next payment; foreign subscriptions are refused', async () => {
  const a = stripeMock({ 'GET subscriptions/sub_1': { body: sub({ cancel_at_period_end: true }) }, 'GET invoices': { body: { data: [] } } });
  const b = await loadBilling(row, env, a.f);
  assert.equal(b.cancelAtPeriodEnd, true);
  assert.equal(b.nextPayment, null);
  assert.equal(b.accessEnds, new Date(END * 1000).toISOString());
  assert.ok(!a.calls.some(c => c.key === 'POST invoices/create_preview'));
  const other = stripeMock({ 'GET subscriptions/sub_1': { body: sub({ customer: 'cus_OTHER' }) } });
  assert.equal(await loadBilling(row, env, other.f), null);
  assert.equal(await loadBilling({ stripe_customer_id: null }, env, other.f), null);
});

test('setCancelAtPeriodEnd posts the flag and returns the paid-through date', async () => {
  const { f, calls } = stripeMock({ 'POST subscriptions/sub_1': { body: sub({ cancel_at_period_end: true }) } });
  const r = await setCancelAtPeriodEnd('sub_1', true, env, f);
  assert.equal(calls[0].body.get('cancel_at_period_end'), 'true');
  assert.deepEqual(r, { periodEnd: new Date(END * 1000).toISOString(), cancelAtPeriodEnd: true, status: 'active' });
  assert.equal(await setCancelAtPeriodEnd('../evil', true, env, f), null);
});

test('card update session: reuses the club portal configuration, creates it once when missing, rejects odd URLs', async () => {
  const have = stripeMock({
    'GET billing_portal/configurations': { body: { data: [{ id: 'bpc_other', metadata: {} }, { id: 'bpc_mac', metadata: { mac_portal: 'mac_member_portal_v1' } }] } },
    'POST billing_portal/sessions': { body: { url: 'https://billing.stripe.com/p/session/x' } },
  });
  assert.equal(await createPortalSession('cus_1', 'https://club.test', env, have.f), 'https://billing.stripe.com/p/session/x');
  const sess = have.calls.find(c => c.key === 'POST billing_portal/sessions');
  assert.equal(sess.body.get('configuration'), 'bpc_mac');
  assert.equal(sess.body.get('customer'), 'cus_1');
  assert.equal(sess.body.get('return_url'), 'https://club.test/portal');
  assert.ok(!have.calls.some(c => c.key === 'POST billing_portal/configurations'));

  const none = stripeMock({
    'GET billing_portal/configurations': { body: { data: [] } },
    'POST billing_portal/configurations': { body: { id: 'bpc_new' } },
    'POST billing_portal/sessions': { body: { url: 'https://billing.stripe.com/p/session/y' } },
  });
  assert.equal(await createPortalSession('cus_1', 'https://club.test', env, none.f), 'https://billing.stripe.com/p/session/y');
  const made = none.calls.find(c => c.key === 'POST billing_portal/configurations').body;
  assert.equal(made.get('features[payment_method_update][enabled]'), 'true');
  assert.equal(made.get('features[subscription_cancel][enabled]'), 'false');
  assert.equal(made.get('features[customer_update][enabled]'), 'false');
  assert.equal(made.get('metadata[mac_portal]'), 'mac_member_portal_v1');

  const bad = stripeMock({ 'GET billing_portal/configurations': { body: { data: [{ id: 'c', metadata: { mac_portal: 'mac_member_portal_v1' } }] } }, 'POST billing_portal/sessions': { body: { url: 'http://insecure' } } });
  assert.equal(await createPortalSession('cus_1', 'https://club.test', env, bad.f), null);
  assert.equal(await createPortalSession('nope', 'https://club.test', env, bad.f), null);
});

test('updateCustomerEmail sets the Stripe receipt email', async () => {
  const { f, calls } = stripeMock({ 'POST customers/cus_1': { body: { id: 'cus_1' } } });
  assert.equal(await updateCustomerEmail('cus_1', 'new@x.com', env, f), true);
  assert.equal(calls[0].body.get('email'), 'new@x.com');
  assert.equal(await updateCustomerEmail('bad', 'new@x.com', env, f), false);
});

test('removeFutureRsvps only touches future sessions on/after the cutoff', async () => {
  let q, vals;
  const sql = async (s, ...v) => { if (!q) { q = s.join('?'); vals = v; } return [{ event_id: 1 }, { event_id: 2 }]; };
  assert.equal(await removeFutureRsvps(sql, 42, '2026-12-30T00:00:00Z'), 2);
  assert.match(q, /DELETE FROM event_rsvps/);
  assert.match(q, /starts_at > now\(\)/);
  assert.match(q, />= /);
  assert.deepEqual(vals.filter(v => v === 42 || v === '2026-12-30T00:00:00Z').length >= 2, true);
});

test('access ending releases the member from future sessions and cancels games they host', async () => {
  const qs = [];
  const sql = async (s, ...v) => { const q = s.join('?'); qs.push(q); return /UPDATE events SET status = 'cancelled'/.test(q) ? [{ id: 9 }] : /FROM event_rsvps r/.test(q) ? [] : []; };
  const n = await releaseMemberFromFuture(sql, 42, {});
  assert.equal(n, 1);
  assert.ok(qs.some(q => /DELETE FROM event_rsvps/.test(q)));
  assert.ok(qs.some(q => /UPDATE events SET status = 'cancelled'/.test(q) && /captain_accounts/.test(q) && /starts_at > now\(\)/.test(q)));
});

test('syncSubscription stores cancel state, and only an ended subscription releases future sessions', async () => {
  const run = async subObj => {
    const qs = [];
    const sql = async (s, ...v) => { const q = s.join('?'); qs.push({ q, v }); return /UPDATE roster_signups SET\s+subscription_status/.test(q) ? [{ id: 5 }] : []; };
    await syncSubscription(sql, subObj, {});
    return qs;
  };
  const active = await run(sub({ cancel_at_period_end: true }));
  const upd = active.find(x => /cancel_at_period_end/.test(x.q));
  assert.ok(upd.v.includes(true));
  assert.ok(!active.some(x => /DELETE FROM event_rsvps/.test(x.q)));
  const ended = await run(sub({ status: 'canceled' }));
  assert.ok(ended.some(x => /DELETE FROM event_rsvps/.test(x.q)));
  assert.ok(ended.some(x => /DELETE FROM captain_sessions/.test(x.q)));
  const pastDue = await run(sub({ status: 'past_due' }));
  assert.ok(!pastDue.some(x => /DELETE FROM event_rsvps/.test(x.q)));
});

test('email-change tokens are rate limited atomically and carry the new address', async () => {
  let q, vals;
  const sql = async (s, ...v) => { q = s.join('?'); vals = v; return [{ token_hash: 'h' }]; };
  const t = await issueEmailChangeToken(sql, 7, 'new@x.com');
  assert.ok(typeof t === 'string' && t.length > 20);
  assert.match(q, /'change_email'/);
  assert.ok(vals.includes('new@x.com'));
  assert.equal(await issueEmailChangeToken(async () => [], 7, 'new@x.com'), null);
  const seen = [];
  const tx = async s => s.join('?');
  tx.transaction = async queries => { seen.push(...(await Promise.all(queries))); return [[], [{ token_hash: 'h' }]]; };
  assert.ok(await issueEmailChangeToken(tx, 7, 'new@x.com'));
  assert.ok(seen.some(x => /pg_advisory_xact_lock/.test(x)));
});

test('member emails: cancellation states the paid-through date and removals; email change links and escapes', () => {
  const c = cancelConfirmEmail({ first: 'Greg', accessEnds: '2027-01-03T06:00:00Z', removed: 2, portalLink: 'https://club.test/portal' });
  assert.match(c.text, /will not be charged again/);
  assert.match(c.text, /January 3, 2027/);
  assert.match(c.text, /removed you from 2 upcoming sessions/);
  assert.ok(c.text.includes('https://club.test/portal'));
  assert.match(cancelConfirmEmail({ first: 'G', accessEnds: '2027-01-03T06:00:00Z', removed: 0 }).text, /not signed up for any sessions/);
  const e = emailChangeConfirmEmail({ first: 'G<b>', link: 'https://club.test/portal?token=t&mode=email' });
  assert.ok(e.text.includes('mode=email') && !e.html.includes('<b>'));
  assert.match(emailChangedNoticeEmail({ first: 'G', newEmail: 'n@x.com' }).text, /n@x\.com/);
});

test('account API: needs a login, a real token, the right method and origin', async () => {
  process.env.DATABASE_URL = 'postgres://u:p@localhost/none';
  const req = (action, method = 'POST', body, headers = {}) => handle(new Request(`https://club.test/api/account?action=${action}`, { method, headers, body: body && method === 'POST' ? JSON.stringify(body) : undefined }));
  for (const [a, m] of [['billing', 'GET'], ['portal', 'POST'], ['cancel', 'POST'], ['resume', 'POST'], ['email-request', 'POST']]) assert.equal((await req(a, m, {})).status, 401, a);
  assert.equal((await req('email-confirm', 'POST', { token: 'short' })).status, 400);
  assert.equal((await req('billing', 'POST')).status, 405);
  assert.equal((await req('cancel', 'POST', { confirm: true }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await req('nope', 'GET')).status, 404);
});
