// Campus Pickup Series signups and the owner's campus view. Mounted by lib/account-api.mjs.
//   POST ?action=campus-join   public roster signup (honeypot + 10 tries per hour per IP)
//   GET  ?action=admin-campus  owner only
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';
import { cleanCampus, summarize } from './campus.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
const PER_HOUR = 10;

async function allowed(request, sql) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`${process.env.EVENT_LINK_SECRET || ''}|campus|${ip}`).digest('hex');
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

async function join(request) {
  let body = {}; try { body = JSON.parse(await request.text()); } catch { /* empty */ }
  if (body.website) return reply({ status: 'ok' }); // honeypot: pretend it worked
  const c = cleanCampus(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  const sql = sqlc();
  if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many tries. Please wait an hour.' }, 429);
  const source = String(body.source || 'direct').slice(0, 60);
  await sql`INSERT INTO campus_signups (campus, campus_key, campus_name, name, email, role, sports, note, utm_source, environment)
    VALUES (${c.campus}, ${c.campusKey}, ${c.campusName}, ${c.name}, ${c.email}, ${c.role}, ${c.sports.join(',')}, ${c.note}, ${source}, ${process.env.VERCEL_ENV || 'development'})
    ON CONFLICT (email, campus_key) DO NOTHING`;
  return reply({ status: 'ok' }); // same answer whether new or already on the roster
}

async function list(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const rows = await sql`SELECT id, created_at, campus, campus_name, name, email, role, sports, note, utm_source FROM campus_signups WHERE environment = 'production' ORDER BY created_at DESC LIMIT 2000`;
  return reply({
    status: 'ok', summary: summarize(rows),
    entries: rows.map(r => ({ id: r.id, created: r.created_at, campus: r.campus, campusName: r.campus_name, name: r.name, email: r.email, role: r.role, sports: r.sports, note: r.note, source: r.utm_source })),
  });
}

export const campusRoutes = { 'campus-join': ['POST', join], 'admin-campus': ['GET', list] };
