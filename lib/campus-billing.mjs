// Campus subscription billing: Stripe Checkout with a 14-day trial, then $4.99/month or $19.99/year.
// Reuses the club's Stripe key rules (lib/membership-plans.mjs): previews and un-switched production stay on the sandbox
// key; a live key is used only when LIVE_PAYMENTS_ENABLED=1 on Production. Prices are created on first use by lookup key,
// so no price IDs are hardcoded and nothing is created in the live account until go-live.
import { stripe } from './stripe-checkout.mjs';
import { stripeSecretKey } from './membership-plans.mjs';
import { PLANS, TRIAL_DAYS, CAMPUSES } from './campus.mjs';
import { sendMail } from './mailer.mjs';
import { sendOwnerMessage } from './owner-alert.mjs';

export const campusBillingConfigured = (env = process.env) => Boolean(stripeSecretKey(env));

export async function ensureCampusPrice(plan, env = process.env, fetchImpl = fetch) {
  const p = PLANS[plan];
  const found = await stripe(`prices?${new URLSearchParams({ 'lookup_keys[]': p.lookup, active: 'true', limit: '1' })}`, {}, env, fetchImpl);
  if (found.ok && found.body?.data?.[0]?.id) return found.body.data[0].id;
  const made = await stripe('prices', { method: 'POST', params: {
    currency: 'usd', unit_amount: String(p.cents), 'recurring[interval]': p.interval, lookup_key: p.lookup,
    'product_data[name]': p.name, 'product_data[metadata][kind]': 'campus',
  } }, env, fetchImpl);
  if (!made.ok) throw new Error('Could not create campus price');
  return made.body.id;
}

export async function createCampusCheckout({ row, plan, origin }, env = process.env, fetchImpl = fetch) {
  const price = await ensureCampusPrice(plan, env, fetchImpl);
  const meta = { kind: 'campus', campus: row.campus, campus_signup_id: String(row.id), plan };
  const params = {
    mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': '1',
    'subscription_data[trial_period_days]': String(TRIAL_DAYS),
    payment_method_collection: 'always', customer_email: row.email, client_reference_id: `campus-${row.id}`,
    'custom_text[submit][message]': `Free for ${TRIAL_DAYS} days, then ${PLANS[plan].label} until you cancel. Cancel anytime before the trial ends and you pay nothing.`,
    success_url: `${origin}/campus/arlington?checkout=success`,
    cancel_url: `${origin}/campus/arlington?checkout=cancel`,
  };
  for (const [k, v] of Object.entries(meta)) { params[`metadata[${k}]`] = v; params[`subscription_data[metadata][${k}]`] = v; }
  const r = await stripe('checkout/sessions', { method: 'POST', params }, env, fetchImpl);
  if (!r.ok || !r.body?.url) throw new Error('Could not start checkout');
  return { url: r.body.url, sessionId: r.body.id };
}

const statusFor = s => (s === 'trialing' ? 'trialing' : s === 'active' ? 'active' : s === 'past_due' ? 'past_due' : ['canceled', 'unpaid', 'incomplete_expired'].includes(s) ? 'canceled' : null);

// checkout.session.completed for a campus session: marks the signup, attaches Stripe ids, tells the owner and the member.
export async function campusCheckoutDone(sql, session, env = process.env, fetchImpl = fetch) {
  const id = Number(session?.metadata?.campus_signup_id);
  if (!Number.isInteger(id)) return;
  const before = (await sql`SELECT status, stripe_subscription_id FROM campus_signups WHERE id = ${id}`)[0];
  if (!before) return;
  if (before.stripe_subscription_id && before.stripe_subscription_id === (session.subscription || null)) return; // webhook retry: already recorded
  const rows = await sql`UPDATE campus_signups SET status = 'trialing', stripe_customer_id = ${session.customer || null},
      stripe_subscription_id = ${session.subscription || null} WHERE id = ${id} RETURNING name, email, campus, plan`;
  const r = rows[0];
  if (!r) return;
  const campus = CAMPUSES[r.campus]?.name || r.campus;
  await sendOwnerMessage({ subject: `New campus trial: ${r.name} (${campus})`, text: `${r.name} <${r.email}> started a ${TRIAL_DAYS}-day trial on the ${r.plan} plan for ${campus}.` }, env, fetchImpl, ['owner-alert', 'campus']).catch(() => {});
  await sendMail({ to: r.email, subject: `You are on the ${campus} roster`, text: `Hi ${r.name},\n\nYour ${TRIAL_DAYS}-day free trial has started. We will email you here when games are scheduled.\n\nCancel anytime before the trial ends and you pay nothing. After that your plan is ${PLANS[r.plan]?.label || r.plan} until you cancel.\n\nCampus Pickup Series` }, env, fetchImpl).catch(() => {});
}

// customer.subscription.updated / deleted for a campus subscription.
export async function campusSyncSubscription(sql, sub) {
  const status = statusFor(String(sub?.status || ''));
  if (!sub?.id || !status) return;
  const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null;
  await sql`UPDATE campus_signups SET status = ${status}, trial_ends_at = COALESCE(${trialEnd}::timestamptz, trial_ends_at),
      cancel_at_period_end = ${sub.cancel_at_period_end === true} WHERE stripe_subscription_id = ${sub.id}`;
}
