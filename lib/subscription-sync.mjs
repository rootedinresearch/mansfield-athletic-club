// Keeps membership/Captain entitlement in step with Stripe after the first payment:
// customer.subscription.updated / .deleted (covers renewal failures, cancellations, add-on removal).
import { periodEnd, planSummary } from './billing.mjs';
import { releaseMemberFromFuture } from './events-store.mjs';
import { handleStripeCancel, markResumedByEvent } from './cancellations.mjs';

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

export async function syncSubscription(sql, sub, env = process.env, eventCreated = null) {
  if (!sub?.id) return;
  const s = subscriptionState(sub);
  const rows = await sql`UPDATE roster_signups SET
      subscription_status = ${s.status},
      captain_active = (${s.captainActive} OR captain_granted),
      cancel_at_period_end = ${sub.cancel_at_period_end === true},
      current_period_end = COALESCE(${periodEnd(sub)}::timestamptz, current_period_end),
      trial_ends_at = COALESCE(${Number.isFinite(sub.trial_end) ? new Date(sub.trial_end * 1000).toISOString() : null}::timestamptz, trial_ends_at),
      renewal_amount_cents = COALESCE(${planSummary(sub).amountCents || null}, renewal_amount_cents),
      payment_status = COALESCE(${s.paymentStatus}, payment_status)
    WHERE stripe_subscription_id = ${sub.id} RETURNING id`;
  if (rows[0] && s.paymentStatus && s.paymentStatus !== 'paid') {
    await sql`DELETE FROM captain_sessions WHERE account_id IN
      (SELECT id FROM captain_accounts WHERE roster_signup_id = ${rows[0].id})`;
  }
  // Paid time is over: take them off every future session (and cancel games they host).
  if (rows[0] && s.paymentStatus === 'canceled') await releaseMemberFromFuture(sql, rows[0].id, env);
  // Member and owner emails for cancellations that did not start in the portal (no-op if already recorded).
  if (rows[0] && (sub.cancel_at_period_end === true || s.paymentStatus === 'canceled')) {
    // An ended subscription has no paid time left, so the member email must not promise access until period end.
    const accessEnds = s.paymentStatus === 'canceled' ? null : periodEnd(sub);
    await handleStripeCancel(sql, rows[0].id, { accessEnds }, env);  // throws on a failed email so the webhook answers 500 and Stripe retries the unsent one
  } else if (rows[0] && s.paymentStatus === 'paid' && eventCreated) {
    await markResumedByEvent(sql, rows[0].id, eventCreated).catch(() => {});
  }
}
