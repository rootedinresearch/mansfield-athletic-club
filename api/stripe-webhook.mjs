import { verifyWebhook } from '../lib/stripe-checkout.mjs';
import { recordCheckout } from '../lib/payment-complete.mjs';

// Stripe Dashboard -> Webhooks -> endpoint https://<site>/api/stripe-webhook,
// events: checkout.session.completed, checkout.session.async_payment_succeeded.
export default {
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const raw = await request.text();
    if (!verifyWebhook(raw, request.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) {
      return new Response('Bad signature', { status: 400 });
    }
    const event = JSON.parse(raw);
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && process.env.DATABASE_URL) {
      try { await recordCheckout(event.data.object); }
      catch { console.error('Webhook update failed'); return new Response('Retry', { status: 500 }); }
    }
    return Response.json({ received: true });
  },
};
