import { neon } from '@neondatabase/serverless';
import { checkoutConfigured, createCheckout } from '../lib/stripe-checkout.mjs';
import { referralFor } from '../lib/referrals.mjs';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const origin = new URL(request.url).origin;
    const sent = request.headers.get('origin');
    if (sent && sent !== origin) return reply({ status: 'error', message: 'Please start checkout from the site.' }, 403);
    if (!checkoutConfigured() || !process.env.DATABASE_URL) return reply({ status: 'error', message: 'Membership checkout is not open yet.' }, 503);
    let requestId, billingPeriod;
    try { ({ requestId, billingPeriod } = JSON.parse(await request.text())); } catch { return reply({ status: 'error', message: 'Invalid request.' }, 400); }
    if (!/^[0-9a-f-]{36}$/i.test(requestId || '')) return reply({ status: 'error', message: 'Invalid request.' }, 400);
    if (billingPeriod && !['monthly', 'annual'].includes(billingPeriod)) return reply({ status: 'error', message: 'Invalid billing period.' }, 400);
    const sql = neon(process.env.DATABASE_URL);
    const rows = await sql`SELECT id, email, billing_period, club_captain FROM roster_signups WHERE request_id = ${requestId} AND qualified = true`;
    if (!rows[0]) return reply({ status: 'error', message: 'Signup not found.' }, 404);
    try {
      const session = await createCheckout({ signup: rows[0], origin, billingPeriod: billingPeriod || rows[0].billing_period || 'monthly', clubCaptain: rows[0].club_captain === true, referral: await referralFor(sql, rows[0].id).catch(() => null) });
      await sql`UPDATE roster_signups SET billing_period = ${billingPeriod || rows[0].billing_period || 'monthly'}, checkout_started_at = now(), stripe_checkout_session_id = ${session.id}, payment_status = CASE WHEN payment_status = 'paid' THEN payment_status ELSE 'pending' END, founding_free_month_offered = ${session.foundingFreeMonth} WHERE id = ${rows[0].id}`;
      return reply({ status: 'ok', url: session.url, foundingFreeMonth: session.foundingFreeMonth });
    } catch {
      console.error('Stripe checkout failed');
      return reply({ status: 'error', message: 'Could not start checkout. Please try again.' }, 502);
    }
  },
};
