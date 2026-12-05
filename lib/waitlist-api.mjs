// Public waitlist signup and the owner's waitlist view. Mounted by lib/account-api.mjs.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';
import { cleanWaitlist, summarize } from './waitlist.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
const PER_HOUR = 10;

async function allowed(request, sql) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`${process.env.EVENT_LINK_SECRET || ''}|wl|${ip}`).digest('hex');
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

async function join(request) {
  let body = {}; try { body = JSON.parse(await request.text()); } catch { /* empty */ }
  if (body.website) return reply({ status: 'ok' }); // honeypot: pretend it worked
  const c = cleanWaitlist(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  const sql = sqlc();
  if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many tries. Please wait an hour.' }, 429);
  const source = String(body.source || 'direct').slice(0, 60);
  await sql`INSERT INTO waitlist_signups (name, email, zip, interest, note, utm_source, environment)
    VALUES (${c.name}, ${c.email}, ${c.zip}, ${c.interest}, ${c.note}, ${source}, ${process.env.VERCEL_ENV || 'development'})
    ON CONFLICT (email, interest, zip) DO NOTHING`;
  return reply({ status: 'ok' }); // same answer whether new or already on the list
}

async function list(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const rows = await sql`SELECT id, created_at, name, email, zip, interest, note, utm_source FROM waitlist_signups WHERE environment = 'production' ORDER BY created_at DESC LIMIT 2000`;
  return reply({ status: 'ok', summary: summarize(rows), entries: rows.map(r => ({ id: r.id, created: r.created_at, name: r.name, email: r.email, zip: r.zip, interest: r.interest, note: r.note, source: r.utm_source })) });
}

export const waitlistRoutes = { 'waitlist-join': ['POST', join], 'admin-waitlist': ['GET', list] };
