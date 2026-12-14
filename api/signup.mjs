import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { createSignupHandler } from '../lib/signup-handler.mjs';
import { sendWelcomeEmail } from '../lib/welcome-email.mjs';
import { sendOwnerMessage } from '../lib/owner-alert.mjs';
import { checkoutConfigured, createCheckout } from '../lib/stripe-checkout.mjs';
import { resolveOffer } from '../lib/promo-api.mjs';
import { cleanRef } from '../lib/referrals.mjs';
import { quizAnswerLines } from '../lib/qualify.mjs';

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
         sms_consent, sms_consent_at, billing_period, club_captain, referred_by_code, terms_ip, terms_evidence, promo_code, schedule_delivery)
      VALUES (${entry.requestId}, ${entry.name}, ${entry.phone}, ${entry.email},
        ${entry.competitions}, ${entry.utmSource || 'direct'}, ${entry.utmCampaign},
        ${entry.pageUrl}, ${entry.rulesConfirmed}, ${process.env.VERCEL_ENV || 'development'},
        ${entry.dob}, ${JSON.stringify(entry.quizAnswers)}::jsonb, ${entry.qualified}, ${entry.meetsProfile}, ${entry.quizReasons}, ${entry.ageAtSignup},
        ${entry.termsAccepted}, now(), ${entry.termsVersion}, ${entry.paymentStatus},
        ${entry.smsConsent}, ${entry.smsConsent ? new Date().toISOString() : null}, ${entry.billingPeriod}, ${entry.clubCaptain}, ${cleanRef(entry.refCode) || null},
        ${entry.termsIp || null}, ${JSON.stringify(entry.termsEvidence || {})}::jsonb, ${entry.promoCode || null}, ${entry.scheduleDelivery || 'email'})
      ON CONFLICT (request_id) DO UPDATE SET request_id = EXCLUDED.request_id,
        -- A quiz-lead row (saved earlier by lib/lead-api.mjs) is completed here; never rewrite a paid row.
        full_name = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.full_name ELSE EXCLUDED.full_name END,
        phone = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.phone ELSE EXCLUDED.phone END,
        email = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.email ELSE EXCLUDED.email END,
        competitions = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.competitions ELSE EXCLUDED.competitions END,
        utm_source = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.utm_source ELSE EXCLUDED.utm_source END,
        utm_campaign = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.utm_campaign ELSE EXCLUDED.utm_campaign END,
        page_url = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.page_url ELSE EXCLUDED.page_url END,
        rules_confirmed = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.rules_confirmed ELSE EXCLUDED.rules_confirmed END,
        date_of_birth = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.date_of_birth ELSE EXCLUDED.date_of_birth END,
        quiz_answers = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.quiz_answers ELSE EXCLUDED.quiz_answers END,
        qualified = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.qualified ELSE EXCLUDED.qualified END,
        meets_profile = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.meets_profile ELSE EXCLUDED.meets_profile END,
        quiz_reasons = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.quiz_reasons ELSE EXCLUDED.quiz_reasons END,
        age_at_signup = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.age_at_signup ELSE EXCLUDED.age_at_signup END,
        terms_accepted = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.terms_accepted ELSE EXCLUDED.terms_accepted END,
        terms_accepted_at = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.terms_accepted_at ELSE EXCLUDED.terms_accepted_at END,
        terms_version = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.terms_version ELSE EXCLUDED.terms_version END,
        payment_status = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.payment_status ELSE EXCLUDED.payment_status END,
        sms_consent = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.sms_consent ELSE EXCLUDED.sms_consent END,
        sms_consent_at = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.sms_consent_at ELSE EXCLUDED.sms_consent_at END,
        terms_ip = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.terms_ip ELSE EXCLUDED.terms_ip END,
        terms_evidence = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.terms_evidence ELSE EXCLUDED.terms_evidence END,
        schedule_delivery = CASE WHEN roster_signups.payment_status = 'paid' THEN roster_signups.schedule_delivery ELSE EXCLUDED.schedule_delivery END,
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
      const text = `New lead — Mansfield Athletic Club\n\nName: ${entry.name}\nEmail: ${entry.email}\nPhone: ${entry.phone || 'not given'}\nSource: ${entry.utmSource || 'direct'}\nQualified: ${entry.qualified ? 'Yes' : 'No'}\nMeets full profile: ${entry.meetsProfile ? 'Yes' : 'No' + (entry.quizReasons ? ' (' + entry.quizReasons + ')' : '')}\n\nQuiz answers:\n${quizAnswerLines(entry.quizAnswers).join('\n')}`;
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
