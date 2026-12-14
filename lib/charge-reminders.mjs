// Charge reminders: tell a member BEFORE their card is charged.
//  - trial: the free trial ends in N days (default 3, CHARGE_REMINDER_DAYS 1 to 14) and the first payment is coming.
//  - renewal: an annual membership renews in 7 days (the Terms ask for 7 days' notice).
// Monthly renewals after the first payment get no reminder; Stripe's receipt covers those.
// Runs from the cron. Each reminder is claimed in the database first, so overlapping runs never double-send.
import { sendMail, siteUrl } from './mailer.mjs';
import { retrieveSubscription } from './stripe-checkout.mjs';
import { periodEnd, planSummary } from './billing.mjs';

export const RENEWAL_NOTICE_DAYS = 7;

export function reminderDays(env = process.env) {
  const n = Number(env.CHARGE_REMINDER_DAYS);
  return Number.isInteger(n) && n >= 1 && n <= 14 ? n : 3;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateOnly = d => new Date(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
export const dollars = c => (Number.isFinite(c) && c > 0 ? `$${(c / 100).toFixed(2)}` : null);

function wrap(title, paras, link, cta) {
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:520px;margin:auto;background:#111114;border:1px solid #232329;padding:24px">
<div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div><h2 style="margin:12px 0;text-transform:uppercase;font-family:Oswald,Arial,sans-serif">${esc(title)}</h2>
${paras.map(p => `<p style="color:#C9C9D1;line-height:1.5">${esc(p)}</p>`).join('')}
<p><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:14px 20px;min-height:44px;text-decoration:none;font-weight:700;text-transform:uppercase">${esc(cta)}</a></p>
<p style="color:#9A9AA3;font-size:12px">Or paste this link: ${esc(link)}</p></div></div>`;
  const text = [title, '', ...paras.flatMap(p => [p, '']), `${cta}: ${link}`].join('\n');
  return { html, text };
}

// Pure. kind: 'trial' | 'renewal'.
export function chargeReminderEmail({ kind, first, chargeDate, amountCents, plan, portalLink }) {
  const amt = dollars(amountCents);
  const when = dateOnly(chargeDate);
  if (kind === 'trial') {
    const paras = [
      `${first}, your free trial ends on ${when}.`,
      amt ? `That day your card is charged ${amt}${plan === 'annual' ? ' for the year' : ' for the month'}. After that your membership renews until you cancel.` : 'That day your first payment is charged and your membership renews until you cancel.',
      'Want to keep going? Do nothing.',
      'Want out? Cancel in your portal before then and you pay nothing.',
    ];
    return { subject: `Your free trial ends ${when}`, ...wrap('Your trial ends soon', paras, portalLink, 'Open my portal') };
  }
  const paras = [
    `${first}, your annual membership renews on ${when}.`,
    amt ? `That day your card is charged ${amt} for the next year.` : 'That day your card is charged for the next year.',
    'Want to keep going? Do nothing.',
    'Want out? Cancel in your portal before then. You keep access until the end of the year you paid for.',
  ];
  return { subject: `Your membership renews ${when}`, ...wrap('Your membership renews soon', paras, portalLink, 'Open my portal') };
}

// Existing trial members have no trial_ends_at until Stripe tells us. Look a few up per run so nobody is missed.
export async function backfillTrials(sql, env = process.env, getSub = retrieveSubscription) {
  const rows = await sql`SELECT id, stripe_subscription_id FROM roster_signups
    WHERE payment_status = 'paid' AND subscription_status = 'trialing' AND trial_ends_at IS NULL AND stripe_subscription_id IS NOT NULL
    ORDER BY id LIMIT 20`;
  let n = 0;
  for (const r of rows) {
    try {
      const sub = await getSub(r.stripe_subscription_id, env);
      if (!sub) continue;
      const te = Number.isFinite(sub.trial_end) ? new Date(sub.trial_end * 1000).toISOString() : null;
      const amount = planSummary(sub).amountCents || null;
      await sql`UPDATE roster_signups SET trial_ends_at = ${te}::timestamptz, renewal_amount_cents = COALESCE(${amount}, renewal_amount_cents),
        current_period_end = COALESCE(${periodEnd(sub)}::timestamptz, current_period_end) WHERE id = ${r.id}`;
      n += 1;
    } catch { console.error('Trial backfill failed'); }
  }
  return n;
}

const first = name => String(name || '').trim().split(/\s+/)[0] || 'there';

export async function runChargeReminders(sql, env = process.env, fetchImpl = fetch, now = new Date()) {
  try { await backfillTrials(sql, env); } catch { console.error('Trial backfill failed'); }
  const days = reminderDays(env);
  const portalLink = `${siteUrl(env)}/portal`;
  let sent = 0;

  const trials = await sql`SELECT id, email, full_name, trial_ends_at, renewal_amount_cents, billing_period FROM roster_signups
    WHERE payment_status = 'paid' AND subscription_status = 'trialing' AND cancel_at_period_end = false AND qualified = true
      AND trial_reminded_at IS NULL AND trial_ends_at > ${now.toISOString()}::timestamptz
      AND trial_ends_at <= ${now.toISOString()}::timestamptz + (${days} || ' days')::interval
    ORDER BY trial_ends_at LIMIT 50`;
  for (const m of trials) {
    const claim = await sql`UPDATE roster_signups SET trial_reminded_at = now() WHERE id = ${m.id} AND trial_reminded_at IS NULL RETURNING id`;
    if (!claim[0]) continue;
    try {
      const r = await sendMail({ to: m.email, ...chargeReminderEmail({ kind: 'trial', first: first(m.full_name), chargeDate: m.trial_ends_at, amountCents: m.renewal_amount_cents, plan: m.billing_period, portalLink }), labels: ['trial-reminder'] }, env, fetchImpl);
      if (r.sent) sent += 1; else await sql`UPDATE roster_signups SET trial_reminded_at = NULL WHERE id = ${m.id}`;
    } catch {
      console.error('Trial reminder failed');
      await sql`UPDATE roster_signups SET trial_reminded_at = NULL WHERE id = ${m.id}`;
    }
  }

  const renewals = await sql`SELECT id, email, full_name, current_period_end, renewal_amount_cents FROM roster_signups
    WHERE payment_status = 'paid' AND subscription_status = 'active' AND billing_period = 'annual' AND cancel_at_period_end = false AND qualified = true
      AND current_period_end > ${now.toISOString()}::timestamptz
      AND current_period_end <= ${now.toISOString()}::timestamptz + (${RENEWAL_NOTICE_DAYS} || ' days')::interval
      AND renewal_reminded_for IS DISTINCT FROM current_period_end
    ORDER BY current_period_end LIMIT 50`;
  for (const m of renewals) {
    const claim = await sql`UPDATE roster_signups SET renewal_reminded_for = current_period_end
      WHERE id = ${m.id} AND renewal_reminded_for IS DISTINCT FROM current_period_end RETURNING id`;
    if (!claim[0]) continue;
    try {
      const r = await sendMail({ to: m.email, ...chargeReminderEmail({ kind: 'renewal', first: first(m.full_name), chargeDate: m.current_period_end, amountCents: m.renewal_amount_cents, plan: 'annual', portalLink }), labels: ['renewal-reminder'] }, env, fetchImpl);
      if (r.sent) sent += 1; else await sql`UPDATE roster_signups SET renewal_reminded_for = NULL WHERE id = ${m.id}`;
    } catch {
      console.error('Renewal reminder failed');
      await sql`UPDATE roster_signups SET renewal_reminded_for = NULL WHERE id = ${m.id}`;
    }
  }
  return sent;
}
