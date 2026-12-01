// Keeps membership/Captain entitlement in step with Stripe after the first payment:
// customer.subscription.updated / .deleted (covers renewal failures, cancellations, add-on removal).
// Sandbox and live Captain product IDs (see docs/payments-handoff.md).
const CAPTAIN_PRODUCTS = ['mac_club_captain_v1', 'mac_captain_live_v1'];

export function subscriptionState(sub) {
  const status = String(sub?.status || '');
  const active = status === 'active' || status === 'trialing';
  const hasCaptain = (sub?.items?.data || []).some(i => {
    const product = typeof i.price?.product === 'string' ? i.price.product : i.price?.product?.id;
    return CAPTAIN_PRODUCTS.includes(product) || String(i.price?.lookup_key || '').startsWith('mac_captain_');
  });
  const paymentStatus = active ? 'paid' : status === 'past_due' ? 'past_due' : ['canceled', 'unpaid', 'incomplete_expired'].includes(status) ? 'canceled' : null;
  return { status, captainActive: active && hasCaptain, paymentStatus };
}

export async function syncSubscription(sql, sub) {
  if (!sub?.id) return;
  const s = subscriptionState(sub);
  const rows = await sql`UPDATE roster_signups SET
      subscription_status = ${s.status},
      captain_active = ${s.captainActive},
      payment_status = COALESCE(${s.paymentStatus}, payment_status)
    WHERE stripe_subscription_id = ${sub.id} RETURNING id`;
  if (rows[0] && s.paymentStatus && s.paymentStatus !== 'paid') {
    await sql`DELETE FROM captain_sessions WHERE account_id IN
      (SELECT id FROM captain_accounts WHERE roster_signup_id = ${rows[0].id})`;
  }
}
