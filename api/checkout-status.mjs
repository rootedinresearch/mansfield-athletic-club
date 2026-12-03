import { checkoutConfigured, retrieveSession, purchaseValue } from '../lib/stripe-checkout.mjs';
import { recordCheckout } from '../lib/payment-complete.mjs';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

// Called by the Stripe success_url page: /api/checkout-status?session_id=cs_...
export default {
  async fetch(request) {
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    if (!checkoutConfigured() || !process.env.DATABASE_URL) return reply({ status: 'error', message: 'Checkout is not configured.' }, 503);
    const session = await retrieveSession(new URL(request.url).searchParams.get('session_id'));
    if (!session) return reply({ status: 'error', message: 'Payment session not found.' }, 404);
    try {
      const row = await recordCheckout(session);
      if (!row) return reply({ status: 'error', message: 'Signup not found.' }, 404);
      return reply({ status: 'ok', paymentStatus: row.paymentStatus, firstName: (row.name || '').split(' ')[0], email: row.email, clubCaptain: row.clubCaptain === true, purchase: row.paymentStatus === 'paid' ? purchaseValue(session) : null });
    } catch {
      console.error('Checkout status update failed');
      return reply({ status: 'error', message: 'Could not confirm payment yet. Refresh in a moment.' }, 503);
    }
  },
};
