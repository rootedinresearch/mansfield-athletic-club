import { neon } from '@neondatabase/serverless';
import { sessionPaid } from './stripe-checkout.mjs';
import { sendWelcomeEmail } from './welcome-email.mjs';

// Shared by the success-page lookup and the Stripe webhook. Idempotent: marks the row
// paid and sends the welcome email at most once (welcome_emailed_at claim).
export async function recordCheckout(session) {
  const sql = neon(process.env.DATABASE_URL);
  const id = Number(session?.client_reference_id || session?.metadata?.roster_signup_id);
  if (!id) return null;
  const paid = sessionPaid(session);
  const rows = await sql`
    UPDATE roster_signups SET
      stripe_checkout_session_id = ${session.id},
      stripe_customer_id = COALESCE(${session.customer || null}, stripe_customer_id),
      stripe_subscription_id = COALESCE(${session.subscription || null}, stripe_subscription_id),
      payment_status = CASE WHEN ${paid} THEN 'paid' ELSE payment_status END,
      paid_at = CASE WHEN ${paid} AND paid_at IS NULL THEN now() ELSE paid_at END
    WHERE id = ${id}
    RETURNING id, full_name, email, payment_status, qualified`;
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
  return { name: row.full_name, email: row.email, paymentStatus: row.payment_status, qualified: row.qualified };
}
