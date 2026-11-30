import { neon } from '@neondatabase/serverless';
import { createSignupHandler } from '../lib/signup-handler.mjs';

export default {
  fetch: createSignupHandler(async entry => {
    if (!process.env.DATABASE_URL) throw new Error('Database not configured');
    const sql = neon(process.env.DATABASE_URL);
    const rows = await sql`
      INSERT INTO roster_signups
        (request_id, full_name, phone, email, competitions, utm_source,
         utm_campaign, page_url, rules_confirmed, environment)
      VALUES (${entry.requestId}, ${entry.name}, ${entry.phone}, ${entry.email},
        ${entry.competitions}, ${entry.utmSource || 'direct'}, ${entry.utmCampaign},
        ${entry.pageUrl}, ${entry.rulesConfirmed}, ${process.env.VERCEL_ENV || 'development'})
      ON CONFLICT (request_id) DO UPDATE SET request_id = EXCLUDED.request_id
      RETURNING id`;
    return rows[0]?.id;
  }),
};
