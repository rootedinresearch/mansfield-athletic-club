import { neon } from '@neondatabase/serverless';
import { checkoutConfigured, createCheckout } from '../lib/stripe-checkout.mjs';
import { referralFor } from '../lib/referrals.mjs';

// Direct-to-Stripe link for lead follow-up emails: /api/pay?r=<request id>. Creates a fresh Checkout Session
// (they expire) and redirects to it. The request id is the lead's private, unguessable id.
export default {
  async fetch(request) {
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    const url = new URL(request.url);
    const origin = url.origin;
    const back = status => Response.redirect(`${origin}/join?checkout=${status}`, 303);
    const requestId = url.searchParams.get('r') || '';
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !checkoutConfigured() || !process.env.DATABASE_URL) return back('cancel');
    const sql = neon(process.env.DATABASE_URL);
    const rows = await sql`SELECT id, email, billing_period, club_captain, payment_status FROM roster_signups WHERE request_id = ${requestId} AND qualified = true`;
    if (!rows[0] || rows[0].payment_status === 'paid') return back('cancel');
    try {
      const period = rows[0].billing_period || 'monthly';
      const session = await createCheckout({ signup: rows[0], origin, billingPeriod: period, clubCaptain: rows[0].club_captain === true, referral: await referralFor(sql, rows[0].id).catch(() => null) });
      await sql`UPDATE roster_signups SET checkout_started_at = now(), stripe_checkout_session_id = ${session.id}, payment_status = 'pending', founding_free_month_offered = ${session.foundingFreeMonth} WHERE id = ${rows[0].id}`;
      return new Response(null, { status: 303, headers: { Location: session.url, 'Cache-Control': 'no-store' } });
    } catch {
      console.error('Lead checkout link failed');
      return back('cancel');
    }
  },
};
