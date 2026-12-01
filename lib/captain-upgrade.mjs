// One-tap Club Captain upgrade for an existing member. The member is charged the full Captain price today (no proration),
// and the Captain price is added to their subscription so every renewal includes it. Sandbox until the owner's go-live
// switch (stripeSecretKey/isLiveMode decide). No SDK.
import { stripeSecretKey, isLiveMode, membershipConfig, LIVE_CAPTAIN_PRODUCT } from './membership-plans.mjs';
import { subscriptionState } from './subscription-sync.mjs';

async function call(path, { method = 'GET', params, key } = {}, env, fetchImpl) {
  const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${stripeSecretKey(env)}`, 'Content-Type': 'application/x-www-form-urlencoded', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: params ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(15000),
  });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
}

const idOf = x => (typeof x === 'string' ? x : x?.id);
const fail = (code, message) => ({ ok: false, code, message });

// Returns { ok: true, already?, chargedCents, invoiceId } or { ok: false, code, message, alert? }.
export async function upgradeToCaptain(row, env = process.env, fetchImpl = fetch) {
  if (!stripeSecretKey(env)) return fail('unavailable', 'Upgrades are not available right now. Email us and we will help.');
  if (!row?.stripe_subscription_id || !row?.stripe_customer_id) return fail('no_subscription', 'No active membership found. Email us and we will help.');
  const subR = await call(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}?expand[]=items.data.price`, {}, env, fetchImpl);
  const sub = subR.body;
  if (!subR.ok || idOf(sub.customer) !== row.stripe_customer_id) return fail('no_subscription', 'No active membership found. Email us and we will help.');
  if (subscriptionState(sub).captainActive) return { ok: true, already: true };
  if (sub.status !== 'active') return fail('inactive', 'Your membership needs to be active and paid up before you can add Captain.');
  if (sub.cancel_at_period_end === true) return fail('canceling', 'Your membership is set to end. Keep your membership first, then add Captain.');

  const annual = sub.items?.data?.[0]?.price?.recurring?.interval === 'year';
  const lookup = annual ? membershipConfig(env).captainAnnual : membershipConfig(env).captainMonthly;
  if (!lookup) return fail('unavailable', 'Upgrades are not available right now. Email us and we will help.');
  const priceR = await call(`prices?${new URLSearchParams({ 'lookup_keys[]': lookup })}`, {}, env, fetchImpl);
  const price = priceR.body.data?.[0];
  const cents = annual ? 8400 : 700;
  const live = isLiveMode(env);
  if (!priceR.ok || !price?.active || price.currency !== 'usd' || price.unit_amount !== cents ||
      price.recurring?.interval !== (annual ? 'year' : 'month') || (live && (price.livemode !== true || idOf(price.product) !== LIVE_CAPTAIN_PRODUCT))) {
    return fail('unavailable', 'Upgrades are not available right now. Email us and we will help.');
  }

  // 1) Charge today. A draft invoice holds the line item so it can never leak onto the next renewal invoice if this fails.
  const stamp = Math.floor(Date.now() / 60000);
  const key = `captain-upgrade-${sub.id}-${price.id}-${stamp}`;
  const inv = await call('invoices', { method: 'POST', key: `${key}-inv`, params: {
    customer: row.stripe_customer_id, collection_method: 'charge_automatically', auto_advance: 'false', pending_invoice_items_behavior: 'exclude',
    description: 'Club Captain add-on', 'metadata[roster_signup_id]': String(row.id), 'metadata[kind]': 'captain_upgrade' } }, env, fetchImpl);
  if (!inv.ok) return fail('stripe', 'We could not start the upgrade. You were not charged.');
  const invoiceId = inv.body.id;
  const item = await call('invoiceitems', { method: 'POST', key: `${key}-item`, params: {
    customer: row.stripe_customer_id, invoice: invoiceId, amount: String(cents), currency: 'usd',
    description: 'Club Captain add-on (charged today, then renews with your membership)' } }, env, fetchImpl);
  const voidIt = () => call(`invoices/${encodeURIComponent(invoiceId)}/void`, { method: 'POST' }, env, fetchImpl).catch(() => {});
  if (!item.ok) { await voidIt(); return fail('stripe', 'We could not start the upgrade. You were not charged.'); }
  const fin = await call(`invoices/${encodeURIComponent(invoiceId)}/finalize_invoice`, { method: 'POST', params: { auto_advance: 'false' } }, env, fetchImpl);
  if (!fin.ok) { await voidIt(); return fail('stripe', 'We could not start the upgrade. You were not charged.'); }
  const method = idOf(sub.default_payment_method);
  const paid = await call(`invoices/${encodeURIComponent(invoiceId)}/pay`, { method: 'POST', params: method ? { payment_method: method } : {} }, env, fetchImpl);
  if (!paid.ok || paid.body.status !== 'paid') {
    await voidIt();
    return fail('card_declined', 'Your card was declined, so nothing was charged. Update your card in Account, then try again.');
  }

  // 2) Add Captain to the subscription without proration (they already paid today); it is billed with the next renewal.
  const add = await call('subscription_items', { method: 'POST', key: `${key}-add`, params: {
    subscription: sub.id, price: price.id, quantity: '1', proration_behavior: 'none', 'metadata[kind]': 'captain_upgrade' } }, env, fetchImpl);
  if (!add.ok) {
    return { ok: false, code: 'charged_not_added', alert: { invoiceId, subscriptionId: sub.id },
      message: 'You were charged, but we could not finish adding Captain. We have been alerted and will fix it right away.' };
  }
  return { ok: true, chargedCents: cents, invoiceId, annual };
}

// Gives up Captain: removes the Captain price from the subscription. No refund for the current period (proration off);
// the membership itself is untouched. Returns { ok: true, already? } or { ok: false, code, message }.
export async function removeCaptain(row, env = process.env, fetchImpl = fetch) {
  if (!stripeSecretKey(env)) return fail('unavailable', 'This is not available right now. Email us and we will help.');
  if (!row?.stripe_subscription_id || !row?.stripe_customer_id) return fail('no_subscription', 'No active membership found. Email us and we will help.');
  const subR = await call(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}?expand[]=items.data.price`, {}, env, fetchImpl);
  const sub = subR.body;
  if (!subR.ok || idOf(sub.customer) !== row.stripe_customer_id) return fail('no_subscription', 'No active membership found. Email us and we will help.');
  const captainItems = (sub.items?.data || []).filter(i => {
    const product = idOf(i.price?.product);
    return product === 'mac_club_captain_v1' || product === LIVE_CAPTAIN_PRODUCT || String(i.price?.lookup_key || '').startsWith('mac_captain_');
  });
  if (!captainItems.length) return { ok: true, already: true };
  if ((sub.items?.data || []).length === captainItems.length) return fail('only_item', 'Could not remove Captain from this account. Email us and we will help.');
  for (const item of captainItems) {
    const d = await call(`subscription_items/${encodeURIComponent(item.id)}`, { method: 'DELETE', params: { proration_behavior: 'none' } }, env, fetchImpl);
    if (!d.ok) return fail('stripe', 'Could not give up Captain right now. You were not changed. Try again, or email us.');
  }
  return { ok: true };
}
