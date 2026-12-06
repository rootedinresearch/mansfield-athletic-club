import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { createSignupHandler } from '../lib/signup-handler.mjs';
import { sendWelcomeEmail } from '../lib/welcome-email.mjs';
import { sendOwnerMessage } from '../lib/owner-alert.mjs';
import { checkoutConfigured, createCheckout } from '../lib/stripe-checkout.mjs';
import { resolveOffer } from '../lib/promo-api.mjs';
import { cleanRef } from '../lib/referrals.mjs';

const MAX_ATTEMPTS_PER_HOUR = 8;
// Per-IP limit using a hashed IP (never stored raw). Throws if the table is missing; the handler fails open.
async function allowSignup(request) {
  if (!process.env.DATABASE_URL) return true;
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`${process.env.EVENT_LINK_SECRET || ''}|${ip}`).digest('hex');
  const sql = neon(process.env.DATABASE_URL);
  await sql`DELETE FROM signup_attempts WHERE at < now() - interval '2 days'`;
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= MAX_ATTEMPTS_PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

export default {
  fetch: createSignupHandler(async entry => {
    if (!process.env.DATABASE_URL) throw new Error('Database not configured');
    const sql = neon(process.env.DATABASE_URL);
    // Insert first: contact info persists even if the member abandons Stripe Checkout.
    const rows = await sql`
      INSERT INTO roster_signups
        (request_id, full_name, phone, email, competitions, utm_source,
         utm_campaign, page_url, rules_confirmed, environment,
         date_of_birth, quiz_answers, qualified, meets_profile, quiz_reasons, age_at_signup,
         terms_accepted, terms_accepted_at, terms_version, payment_status,
         sms_consent, sms_consent_at, billing_period, club_captain, referred_by_code, terms_ip, terms_evidence, promo_code)
      VALUES (${entry.requestId}, ${entry.name}, ${entry.phone}, ${entry.email},
        ${entry.competitions}, ${entry.utmSource || 'direct'}, ${entry.utmCampaign},
        ${entry.pageUrl}, ${entry.rulesConfirmed}, ${process.env.VERCEL_ENV || 'development'},
        ${entry.dob}, ${JSON.stringify(entry.quizAnswers)}::jsonb, ${entry.qualified}, ${entry.meetsProfile}, ${entry.quizReasons}, ${entry.ageAtSignup},
        ${entry.termsAccepted}, now(), ${entry.termsVersion}, ${entry.paymentStatus},
        ${entry.smsConsent}, ${entry.smsConsent ? new Date().toISOString() : null}, ${entry.billingPeriod}, ${entry.clubCaptain}, ${cleanRef(entry.refCode) || null},
        ${entry.termsIp || null}, ${JSON.stringify(entry.termsEvidence || {})}::jsonb, ${entry.promoCode || null})
      ON CONFLICT (request_id) DO UPDATE SET request_id = EXCLUDED.request_id,
        -- A retry after a checkout error may change plan, Captain or the code: keep the latest choice (never after payment).
        billing_period = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.billing_period ELSE EXCLUDED.billing_period END,
        club_captain = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.club_captain ELSE EXCLUDED.club_captain END,
        referred_by_code = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.referred_by_code ELSE EXCLUDED.referred_by_code END,
        promo_code = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.promo_code ELSE EXCLUDED.promo_code END
      RETURNING id, (xmax = 0) AS inserted`;
    if (!rows[0]) return null;
    if (rows[0].inserted) {
      // Heads-up to the owner for every new lead (paid members get their own alert after payment).
      const tag = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production' ? '[TEST] ' : '';
      const text = `New lead — Mansfield Athletic Club\n\nName: ${entry.name}\nEmail: ${entry.email}\nPhone: ${entry.phone || 'not given'}\nSource: ${entry.utmSource || 'direct'}\nQualified: ${entry.qualified ? 'Yes' : 'No'}\nMeets full profile: ${entry.meetsProfile ? 'Yes' : 'No' + (entry.quizReasons ? ' (' + entry.quizReasons + ')' : '')}`;
      try { await sendOwnerMessage({ subject: `${tag}New MAC lead: ${entry.name}`, text, html: `<pre style="font-family:Arial,sans-serif;font-size:14px">${text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>` }, process.env, fetch, ['owner-alert', 'new-lead']); }
      catch { console.error('Lead alert failed'); }
    }
    return { id: rows[0].id, inserted: rows[0].inserted };
  }, {
    // Only used when Stripe isn't configured; otherwise the welcome email goes out after payment.
    afterSave: async entry => {
      const result = await sendWelcomeEmail(entry);
      if (result.sent && process.env.DATABASE_URL) {
        const sql = neon(process.env.DATABASE_URL);
        await sql`UPDATE roster_signups SET welcome_emailed_at = now() WHERE request_id = ${entry.requestId}`;
      }
      return result;
    },
    allowSignup,
    checkoutEnabled: checkoutConfigured,
    startCheckout: async (entry, id, origin) => {
      const sql = neon(process.env.DATABASE_URL);
      const { referral, promo } = await resolveOffer(sql, id, entry.promoCode, entry.billingPeriod);
      const session = await createCheckout({ signup: { id, email: entry.email }, origin, billingPeriod: entry.billingPeriod, clubCaptain: entry.clubCaptain, referral, promo });
      await sql`UPDATE roster_signups SET stripe_checkout_session_id = ${session.id}, checkout_started_at = now(),
        club_captain = ${entry.clubCaptain}, billing_period = ${entry.billingPeriod}, founding_free_month_offered = ${session.foundingFreeMonth} WHERE id = ${id}`;
      return session;
    },
  }),
};
