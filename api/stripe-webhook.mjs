import { verifyWebhook } from '../lib/stripe-checkout.mjs';
import { recordCheckout } from '../lib/payment-complete.mjs';
import { syncSubscription } from '../lib/subscription-sync.mjs';
import { campusCheckoutDone, campusSyncSubscription } from '../lib/campus-billing.mjs';
import { neon } from '@neondatabase/serverless';

// Stripe Dashboard -> Webhooks -> endpoint https://<site>/api/stripe-webhook,
// events: checkout.session.completed, checkout.session.async_payment_succeeded,
// customer.subscription.updated, customer.subscription.deleted (renewal failures, cancellations, Captain add-on removal).
export default {
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const raw = await request.text();
    if (!verifyWebhook(raw, request.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) {
      return new Response('Bad signature', { status: 400 });
    }
    const event = JSON.parse(raw);
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && process.env.DATABASE_URL) {
      try {
        if (event.data.object?.metadata?.kind === 'campus') { await campusCheckoutDone(neon(process.env.DATABASE_URL), event.data.object); return Response.json({ received: true }); }
        const r = await recordCheckout(event.data.object);
        // A paying Captain whose account-setup email failed: answer 500 so Stripe retries the delivery.
        if (r?.retry) { console.error('Captain invite will be retried'); return new Response('Retry', { status: 500 }); }
      } catch { console.error('Webhook update failed'); return new Response('Retry', { status: 500 }); }
    }
    if (['customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type) && process.env.DATABASE_URL) {
      try {
        if (event.data.object?.metadata?.kind === 'campus') await campusSyncSubscription(neon(process.env.DATABASE_URL), event.data.object);
        else await syncSubscription(neon(process.env.DATABASE_URL), event.data.object, process.env, event.created);
      }
      catch { console.error('Subscription sync failed'); return new Response('Retry', { status: 500 }); }
    }
    return Response.json({ received: true });
  },
};
