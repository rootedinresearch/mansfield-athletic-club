import { neon } from '@neondatabase/serverless';
import { createSignupHandler } from '../lib/signup-handler.mjs';
import { sendWelcomeEmail } from '../lib/welcome-email.mjs';
import { checkoutConfigured } from '../lib/stripe-checkout.mjs';

export default {
  fetch: createSignupHandler(async entry => {
    if (!process.env.DATABASE_URL) throw new Error('Database not configured');
    const sql = neon(process.env.DATABASE_URL);
    const rows = await sql`
      INSERT INTO roster_signups
        (request_id, full_name, phone, email, competitions, utm_source,
         utm_campaign, page_url, rules_confirmed, environment,
         date_of_birth, quiz_answers, qualified)
      VALUES (${entry.requestId}, ${entry.name}, ${entry.phone}, ${entry.email},
        ${entry.competitions}, ${entry.utmSource || 'direct'}, ${entry.utmCampaign},
        ${entry.pageUrl}, ${entry.rulesConfirmed}, ${process.env.VERCEL_ENV || 'development'},
        ${entry.dob}, ${JSON.stringify(entry.quizAnswers)}::jsonb, ${entry.qualified})
      ON CONFLICT (request_id) DO UPDATE SET request_id = EXCLUDED.request_id
      RETURNING id, (xmax = 0) AS inserted`;
    if (!rows[0]) return null;
    return { id: rows[0].id, inserted: rows[0].inserted };
  }, {
    afterSave: async entry => {
      const result = await sendWelcomeEmail(entry);
      if (result.sent && process.env.DATABASE_URL) {
        const sql = neon(process.env.DATABASE_URL);
        await sql`UPDATE roster_signups SET welcome_emailed_at = now() WHERE request_id = ${entry.requestId}`;
      }
      return result;
    },
    checkoutEnabled: checkoutConfigured,
  }),
};
