import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeToCaptain } from '../lib/captain-upgrade.mjs';

const env = { STRIPE_SECRET_KEY: 'sk_test_fake' };
const row = { id: 7, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' };
const sub = (extra = {}) => ({ id: 'sub_1', customer: 'cus_1', status: 'active', default_payment_method: 'pm_1', items: { data: [{ price: { recurring: { interval: 'month' }, product: 'prod_base' } }] }, ...extra });
const captainPrice = { id: 'price_cap', active: true, currency: 'usd', unit_amount: 700, recurring: { interval: 'month' }, product: 'mac_club_captain_v1' };

function fakeStripe({ subscription = sub(), payStatus = 'paid', payOk = true } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    const path = url.replace('https://api.stripe.com/v1/', ''), method = init.method || 'GET', body = new URLSearchParams(init.body || '');
    calls.push({ path, method, body: Object.fromEntries(body) });
    const j = (o, ok = true) => ({ ok, status: ok ? 200 : 402, json: async () => o });
    if (path.startsWith('subscriptions/')) return j(subscription);
    if (path.startsWith('prices?')) return j({ data: [captainPrice] });
    if (path === 'invoices') return j({ id: 'in_1' });
    if (path === 'invoiceitems') return j({ id: 'ii_1' });
    if (path.endsWith('/finalize_invoice')) return j({ id: 'in_1', status: 'open' });
    if (path.endsWith('/pay')) return j({ status: payStatus }, payOk);
    if (path.endsWith('/void')) return j({ status: 'void' });
    if (path === 'subscription_items') return j({ id: 'si_1' });
    return j({}, false);
  };
  return { f, calls };
}

test('charges the full Captain price today, then adds it to the subscription with no proration', async () => {
  const { f, calls } = fakeStripe();
  const r = await upgradeToCaptain(row, env, f);
  assert.equal(r.ok, true);
  assert.equal(r.chargedCents, 700);
  const item = calls.find(c => c.path === 'invoiceitems');
  assert.equal(item.body.amount, '700');
  assert.equal(calls.find(c => c.path === 'invoices').body.pending_invoice_items_behavior, 'exclude');
  assert.equal(calls.find(c => c.path.endsWith('/pay')).body.payment_method, 'pm_1');
  const add = calls.find(c => c.path === 'subscription_items');
  assert.equal(add.body.proration_behavior, 'none');
  assert.equal(add.body.price, 'price_cap');
  assert.ok(calls.findIndex(c => c.path.endsWith('/pay')) < calls.findIndex(c => c.path === 'subscription_items'));
});

test('a declined card voids the invoice and never touches the subscription', async () => {
  const { f, calls } = fakeStripe({ payOk: false, payStatus: 'open' });
  const r = await upgradeToCaptain(row, env, f);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'card_declined');
  assert.ok(calls.some(c => c.path.endsWith('/void')));
  assert.equal(calls.some(c => c.path === 'subscription_items'), false);
});

test('already a Captain, canceling, or someone else subscription is refused without charging', async () => {
  const already = fakeStripe({ subscription: sub({ items: { data: [{ price: { lookup_key: 'mac_captain_monthly_v1', recurring: { interval: 'month' } } }] } }) });
  assert.equal((await upgradeToCaptain(row, env, already.f)).already, true);
  const canceling = fakeStripe({ subscription: sub({ cancel_at_period_end: true }) });
  assert.equal((await upgradeToCaptain(row, env, canceling.f)).code, 'canceling');
  const other = fakeStripe({ subscription: sub({ customer: 'cus_other' }) });
  assert.equal((await upgradeToCaptain(row, env, other.f)).code, 'no_subscription');
  for (const s of [already, canceling, other]) assert.equal(s.calls.some(c => c.path === 'invoices'), false);
});

test('annual members are charged the annual Captain price', async () => {
  const { f, calls } = fakeStripe({ subscription: sub({ items: { data: [{ price: { recurring: { interval: 'year' } } }] } }) });
  const origFetch = f;
  const g = async (url, init) => url.includes('prices?') ? { ok: true, status: 200, json: async () => ({ data: [{ ...captainPrice, unit_amount: 8400, recurring: { interval: 'year' } }] }) } : origFetch(url, init);
  const r = await upgradeToCaptain(row, env, g);
  assert.equal(r.chargedCents, 8400);
});

test('charged but not added raises an alert for the owner', async () => {
  const { f } = fakeStripe();
  const g = async (url, init) => url.endsWith('subscription_items') ? { ok: false, status: 500, json: async () => ({}) } : f(url, init);
  const r = await upgradeToCaptain(row, env, g);
  assert.equal(r.code, 'charged_not_added');
  assert.equal(r.alert.invoiceId, 'in_1');
});

import { removeCaptain } from '../lib/captain-upgrade.mjs';
test('giving up Captain removes only the Captain item, with no proration', async () => {
  const items = [{ id: 'si_base', price: { product: 'prod_base' } }, { id: 'si_cap', price: { product: 'mac_club_captain_v1', lookup_key: 'mac_captain_monthly_v1' } }];
  const calls = [];
  const f = async (url, init = {}) => {
    const path = url.replace('https://api.stripe.com/v1/', ''); calls.push({ path, method: init.method || 'GET', body: init.body });
    return { ok: true, status: 200, json: async () => (path.startsWith('subscriptions/') ? { id: 'sub_1', customer: 'cus_1', items: { data: items } } : {}) };
  };
  const r = await removeCaptain(row, env, f);
  assert.equal(r.ok, true);
  const del = calls.filter(c => c.method === 'DELETE');
  assert.deepEqual(del.map(c => c.path), ['subscription_items/si_cap']);
  assert.match(del[0].body, /proration_behavior=none/);
  const none = await removeCaptain(row, env, async () => ({ ok: true, status: 200, json: async () => ({ id: 'sub_1', customer: 'cus_1', items: { data: [items[0]] } }) }));
  assert.equal(none.already, true);
});
