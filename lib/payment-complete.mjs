import { neon } from '@neondatabase/serverless';
import { sessionPaid, retrieveSubscription, purchaseValue } from './stripe-checkout.mjs';
import { conversionsConfigured, sendServerPurchase } from './server-conversions.mjs';
import { subscriptionState } from './subscription-sync.mjs';
import { planSummary } from './billing.mjs';
import { sendWelcomeEmail } from './welcome-email.mjs';
import { sendOwnerAlert } from './owner-alert.mjs';
import { inviteCaptain } from './captain-accounts.mjs';
import { recordReferralRedemption } from './referrals.mjs';
import { sendReferralEmail } from './referral-email.mjs';

// Shared by the success-page lookup and the Stripe webhook. Idempotent: marks the row
// paid and sends the welcome email at most once (welcome_emailed_at claim).
export async function recordCheckout(session, sql = neon(process.env.DATABASE_URL), getSub = retrieveSubscription) {
  const id = Number(session?.client_reference_id || session?.metadata?.roster_signup_id);
  if (!id) return null;
  let paid = sessionPaid(session);
  // A completed Checkout Session never expires, so replaying an old success link or webhook must not
  // restore access for a cancelled/lapsed subscription: entitlement follows the live subscription.
  let subState = null;
  let trialEnd = null, amountCents = null;
  if (paid && session.subscription) {
    const sub = await getSub(typeof session.subscription === 'string' ? session.subscription : session.subscription.id);
    if (!sub) throw new Error('Subscription lookup failed');
    subState = subscriptionState(sub);
    trialEnd = Number.isFinite(sub.trial_end) ? new Date(sub.trial_end * 1000).toISOString() : null;
    amountCents = planSummary(sub).amountCents || null;
    if (!['active', 'trialing'].includes(subState.status)) paid = false;
  }
  // Captain is decided by what THIS Checkout Session sold (set server-side at creation), never by the
  // roster row, which a re-submitted signup can change after an older base-only session was created.
  const paidCaptain = session?.metadata?.club_captain === 'true';
  const rows = await sql`
    UPDATE roster_signups SET
      stripe_checkout_session_id = CASE WHEN ${paid} THEN ${session.id} ELSE stripe_checkout_session_id END,
      stripe_customer_id = CASE WHEN ${paid} THEN COALESCE(${session.customer || null}, stripe_customer_id) ELSE stripe_customer_id END,
      stripe_subscription_id = CASE WHEN ${paid} THEN COALESCE(${typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || null}, stripe_subscription_id) ELSE stripe_subscription_id END,
      payment_status = CASE WHEN ${paid} THEN 'paid' ELSE payment_status END,
      paid_at = CASE WHEN ${paid} AND paid_at IS NULL THEN now() ELSE paid_at END,
      club_captain = CASE WHEN ${paid} THEN ${paidCaptain} ELSE club_captain END,
      subscription_status = COALESCE(${paid ? subState?.status || null : null}, subscription_status),
      trial_ends_at = COALESCE(${paid ? trialEnd : null}::timestamptz, trial_ends_at),
      renewal_amount_cents = COALESCE(${paid ? amountCents : null}, renewal_amount_cents)
    WHERE id = ${id}
    RETURNING id, full_name, email, payment_status, qualified, club_captain`;
  const row = rows[0];
  if (!row) return null;
  if (paid && row.qualified) {
    const claim = await sql`UPDATE roster_signups SET welcome_emailed_at = now()
      WHERE id = ${id} AND welcome_emailed_at IS NULL RETURNING id`;
    if (claim[0]) {
      try {
        const r = await sendWelcomeEmail({ name: row.full_name, email: row.email });
        if (!r.sent) await sql`UPDATE roster_signups SET welcome_emailed_at = NULL WHERE id = ${id}`;
      } catch {
        await sql`UPDATE roster_signups SET welcome_emailed_at = NULL WHERE id = ${id}`;
        console.error('Welcome email failed');
      }
    }
  }
  let retry = false;
  if (paid && row.qualified) {
    // Paid member: email the create-your-account link automatically. Captain access only if this session sold the add-on.
    if (paidCaptain) {
      await sql`UPDATE roster_signups SET captain_active = true WHERE id = ${id} AND captain_active IS NOT TRUE
        AND COALESCE(subscription_status, 'active') IN ('active', 'trialing')`;
    }
    retry = !(await inviteCaptain(sql, row));
  }
  if (paid && row.qualified) {
    // A friend who paid with a member's referral code counts toward that member's reward.
    try {
      const used = await recordReferralRedemption(sql, session, id);
      if (used) await sendReferralEmail(sql, used.memberId, used.redeemed >= 10 ? 'complete' : 'joined'); // "3 of 10" to the referrer; never throws
    } catch { console.error('Referral redemption failed'); }
    await notifyOwner(sql, id);
  }
  if (paid) await sendConversions(sql, id, session);
  return { name: row.full_name, email: row.email, paymentStatus: row.payment_status, qualified: row.qualified, clubCaptain: row.club_captain === true, retry };
}

// Once per paid member (owner_notified_at claim); released on failure so a Stripe retry resends.
async function notifyOwner(sql, id) {
  try {
    const claim = await sql`UPDATE roster_signups SET owner_notified_at = now()
      WHERE id = ${id} AND owner_notified_at IS NULL
      RETURNING full_name, email, phone, date_of_birth, competitions, utm_source, utm_campaign, environment,
        qualified, sms_consent, club_captain, billing_period, founding_free_month_offered,
        stripe_customer_id, stripe_subscription_id, paid_at`;
    if (!claim[0]) return;
    try {
      const r = await sendOwnerAlert(claim[0]);
      if (!r.sent && !r.skipped) throw new Error('not sent');
      if (r.skipped) await sql`UPDATE roster_signups SET owner_notified_at = NULL WHERE id = ${id}`;
    } catch {
      await sql`UPDATE roster_signups SET owner_notified_at = NULL WHERE id = ${id}`;
      console.error('Owner alert failed');
    }
  } catch { console.error('Owner alert claim failed'); }
}

// Once per paid member (conversion_sent_at claim): tell GA4 and Meta about the purchase from the server, so it is counted
// even when the browser never ran the pixel. Released on failure so the next webhook or status check retries; both
// channels deduplicate on the Checkout Session id. Skipped for visitors who opted out. Never throws.
async function sendConversions(sql, id, session) {
  if (!conversionsConfigured()) return;
  try {
    const claim = await sql`UPDATE roster_signups SET conversion_sent_at = now()
      WHERE id = ${id} AND conversion_sent_at IS NULL AND payment_status = 'paid'
      RETURNING email, utm_source, terms_evidence`;
    if (!claim[0]) return;
    let ok = false;
    try {
      const ev = claim[0].terms_evidence || {};
      const r = await sendServerPurchase({ session, purchase: purchaseValue(session), signupId: id, email: claim[0].email,
        source: claim[0].utm_source, evidence: { ip: ev.ip, userAgent: ev.userAgent }, optOut: ev.trackingOptOut === true });
      ok = r.ok;
    } catch { ok = false; }
    if (!ok) { await sql`UPDATE roster_signups SET conversion_sent_at = NULL WHERE id = ${id}`; console.error('Server conversion send failed'); }
  } catch { console.error('Server conversion claim failed'); }
}
