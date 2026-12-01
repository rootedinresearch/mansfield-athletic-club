// Member billing: live Stripe reads (plan, next payment, invoices), cancel/resume, card-update session,
// customer email sync. No SDK. Always keyed from env (sandbox until the owner's live switch, see membership-plans).
import { stripeSecretKey } from './membership-plans.mjs';

const PORTAL_CONFIG_MARK = 'mac_member_portal_v1';

async function call(path, { method = 'GET', params } = {}, env, fetchImpl) {
  const key = stripeSecretKey(env);
  if (!key) throw new Error('Stripe not configured');
  const url = `https://api.stripe.com/v1/${path}`;
  const r = await fetchImpl(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body };
}

const idOf = x => (typeof x === 'string' ? x : x?.id);

// Stripe moved current_period_end onto subscription items in newer API versions; accept both.
export function periodEnd(sub) {
  const n = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end;
  return Number.isFinite(n) ? new Date(n * 1000).toISOString() : null;
}

export function planSummary(sub) {
  const items = sub?.items?.data || [];
  const interval = items[0]?.price?.recurring?.interval === 'year' ? 'annual' : 'monthly';
  const amountCents = items.reduce((t, i) => t + (i.price?.unit_amount || 0) * (i.quantity || 1), 0);
  return { billingPeriod: interval, amountCents };
}

const money = c => (Number.isFinite(c) ? c : null);

export function shapeInvoice(inv) {
  const url = typeof inv.hosted_invoice_url === 'string' && inv.hosted_invoice_url.startsWith('https://') ? inv.hosted_invoice_url : null;
  return { id: inv.id, number: inv.number || null, date: new Date((inv.created || 0) * 1000).toISOString(), amountCents: money(inv.total),
    amountPaidCents: money(inv.amount_paid), status: inv.status, url };
}

// Everything the portal's billing card needs, read live from Stripe. Only ever called with the signed-in member's own ids.
export async function loadBilling(row, env = process.env, fetchImpl = fetch) {
  if (!row?.stripe_subscription_id || !row?.stripe_customer_id) return null;
  const subR = await call(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, {}, env, fetchImpl);
  if (!subR.ok || idOf(subR.body.customer) !== row.stripe_customer_id) return null;
  const sub = subR.body;
  const active = sub.status === 'active' || sub.status === 'trialing';
  const end = periodEnd(sub);
  const cancelAtEnd = sub.cancel_at_period_end === true;
  const [invR, prevR] = await Promise.all([
    call(`invoices?${new URLSearchParams({ customer: row.stripe_customer_id, limit: '24' })}`, {}, env, fetchImpl),
    active && !cancelAtEnd
      ? call('invoices/create_preview', { method: 'POST', params: { customer: row.stripe_customer_id, subscription: sub.id } }, env, fetchImpl)
      : Promise.resolve(null),
  ]);
  const invoices = (invR.ok ? invR.body.data || [] : []).filter(i => i.status && i.status !== 'draft').map(shapeInvoice);
  const plan = planSummary(sub);
  return {
    status: sub.status, ...plan, cancelAtPeriodEnd: cancelAtEnd,
    accessEnds: cancelAtEnd ? end : null,
    nextPayment: active && !cancelAtEnd && end ? { date: end, amountCents: prevR?.ok ? money(prevR.body.amount_due ?? prevR.body.total) : null } : null,
    invoices,
  };
}

// Stops renewal at the end of the paid period (or undoes that). Returns { periodEnd, cancelAtPeriodEnd } or null.
export async function setCancelAtPeriodEnd(subscriptionId, flag, env = process.env, fetchImpl = fetch) {
  if (!/^sub_[A-Za-z0-9_]+$/.test(subscriptionId || '')) return null;
  const r = await call(`subscriptions/${subscriptionId}`, { method: 'POST', params: { cancel_at_period_end: String(Boolean(flag)) } }, env, fetchImpl);
  if (!r.ok) return null;
  return { periodEnd: periodEnd(r.body), cancelAtPeriodEnd: r.body.cancel_at_period_end === true, status: r.body.status };
}

// Stripe-hosted page where the member updates their card. We only enable card updates and invoice history;
// cancel and email changes stay in our portal. The configuration is found by metadata, or created once.
async function portalConfigId(env, fetchImpl, siteBase) {
  const list = await call(`billing_portal/configurations?${new URLSearchParams({ active: 'true', limit: '100' })}`, {}, env, fetchImpl);
  const found = (list.body.data || []).find(c => c.metadata?.mac_portal === PORTAL_CONFIG_MARK);
  if (found) return found.id;
  const made = await call('billing_portal/configurations', { method: 'POST', params: {
    'metadata[mac_portal]': PORTAL_CONFIG_MARK,
    'business_profile[headline]': 'Mansfield Athletic Club billing',
    'business_profile[terms_of_service_url]': `${siteBase}/terms`,
    'business_profile[privacy_policy_url]': `${siteBase}/privacy`,
    'features[payment_method_update][enabled]': 'true',
    'features[invoice_history][enabled]': 'true',
    'features[customer_update][enabled]': 'false',
    'features[subscription_cancel][enabled]': 'false',
    'features[subscription_update][enabled]': 'false',
  } }, env, fetchImpl);
  if (!made.ok) throw new Error('Billing portal is not set up');
  return made.body.id;
}

export async function createPortalSession(customerId, siteBase, env = process.env, fetchImpl = fetch) {
  if (!/^cus_[A-Za-z0-9_]+$/.test(customerId || '')) return null;
  const configuration = await portalConfigId(env, fetchImpl, siteBase);
  const r = await call('billing_portal/sessions', { method: 'POST', params: { customer: customerId, configuration, return_url: `${siteBase}/portal` } }, env, fetchImpl);
  return r.ok && typeof r.body.url === 'string' && r.body.url.startsWith('https://') ? r.body.url : null;
}

export async function updateCustomerEmail(customerId, email, env = process.env, fetchImpl = fetch) {
  if (!/^cus_[A-Za-z0-9_]+$/.test(customerId || '')) return false;
  const r = await call(`customers/${customerId}`, { method: 'POST', params: { email } }, env, fetchImpl);
  return r.ok;
}
