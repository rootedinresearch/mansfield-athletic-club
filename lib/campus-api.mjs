// Campus Pickup Series signups and the owner's campus view. Mounted by lib/account-api.mjs.
//   POST ?action=campus-join      series-hub 'bring it to my campus' request
//   POST ?action=campus-start     step 1 (name + email) -> { ref }
//   POST ?action=campus-prefs     step 2 (connection + sports)
//   POST ?action=campus-checkout  step 3 (plan + agreements) -> Stripe Checkout URL, 14-day trial
//   GET  ?action=admin-campus  owner only
import { createHash } from 'node:crypto';
import { newToken, sha256 } from './auth.mjs';
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';
import { cleanCampus, cleanStart, cleanPrefs, cleanAgree, summarize, TERMS_VERSION } from './campus.mjs';
import { createCampusCheckout, campusBillingConfigured } from './campus-billing.mjs';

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


// ---- 3-step paid signup. The browser holds a random `ref` from step 1; only its hash is stored. ----
async function readJson(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const OPEN = ['lead', 'checkout_started', 'canceled'];

async function start(request) {
  const body = await readJson(request);
  if (body.website) return reply({ status: 'ok', ref: newToken() }); // honeypot
  const c = cleanStart(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  const sql = sqlc();
  if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many tries. Please wait an hour.' }, 429);
  const ref = newToken();
  const env = process.env.VERCEL_ENV || 'development';
  const [existing] = await sql`SELECT status FROM campus_signups WHERE email = ${c.email} AND campus_key = ${c.campusKey}`;
  if (existing && !OPEN.includes(existing.status)) return reply({ status: 'error', message: 'That email already has an account on this campus. Check your inbox for your confirmation.' }, 409);
  await sql`INSERT INTO campus_signups (campus, campus_key, campus_name, name, email, utm_source, environment, ref_hash, status, step)
    VALUES (${c.campus}, ${c.campusKey}, '', ${c.name}, ${c.email}, ${c.source}, ${env}, ${sha256(ref)}, 'lead', 1)
    ON CONFLICT (email, campus_key) DO UPDATE SET name = EXCLUDED.name, ref_hash = EXCLUDED.ref_hash, utm_source = EXCLUDED.utm_source
    WHERE campus_signups.status IN ('lead', 'checkout_started', 'canceled')`;
  return reply({ status: 'ok', ref });
}

async function prefs(request) {
  const body = await readJson(request);
  const c = cleanPrefs(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  if (typeof body.ref !== 'string' || body.ref.length < 20) return reply({ status: 'error', message: 'Start over from the first step.' }, 400);
  const sql = sqlc();
  const rows = await sql`UPDATE campus_signups SET role = ${c.role}, sports = ${c.sports.join(',')}, note = ${c.note}, step = GREATEST(step, 2)
    WHERE ref_hash = ${sha256(body.ref)} AND status IN ('lead', 'checkout_started', 'canceled') RETURNING id`;
  if (!rows[0]) return reply({ status: 'error', message: 'Start over from the first step.' }, 400);
  return reply({ status: 'ok' });
}

async function checkout(request) {
  const body = await readJson(request);
  const c = cleanAgree(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  if (typeof body.ref !== 'string' || body.ref.length < 20) return reply({ status: 'error', message: 'Start over from the first step.' }, 400);
  const sent = request.headers.get('origin'), origin = new URL(request.url).origin;
  if (sent && sent !== origin) return reply({ status: 'error', message: 'Please start from the site.' }, 403);
  if (!campusBillingConfigured(process.env)) return reply({ status: 'error', message: 'Checkout is not open yet. Your spot is saved; we will email you.' }, 503);
  const sql = sqlc();
  const [row] = await sql`UPDATE campus_signups SET plan = ${c.plan}, terms_version = ${TERMS_VERSION}, terms_accepted_at = now(), status = 'checkout_started', step = 3
    WHERE ref_hash = ${sha256(body.ref)} AND status IN ('lead', 'checkout_started', 'canceled') AND role IS NOT NULL RETURNING id, email, campus`;
  if (!row) return reply({ status: 'error', message: 'Start over from the first step.' }, 400);
  try {
    const { url } = await createCampusCheckout({ row, plan: c.plan, origin }, process.env);
    return reply({ status: 'ok', url });
  } catch { console.error('Campus checkout failed'); return reply({ status: 'error', message: 'Could not start checkout. Please try again.' }, 502); }
}

async function list(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const rows = await sql`SELECT id, created_at, campus, campus_name, name, email, role, sports, note, utm_source, status, plan, step, trial_ends_at FROM campus_signups WHERE environment = 'production' ORDER BY created_at DESC LIMIT 2000`;
  return reply({
    status: 'ok', summary: summarize(rows),
    entries: rows.map(r => ({ id: r.id, created: r.created_at, campus: r.campus, campusName: r.campus_name, name: r.name, email: r.email, role: r.role, sports: r.sports, note: r.note, source: r.utm_source, status: r.status, plan: r.plan, step: r.step, trialEnds: r.trial_ends_at })),
  });
}

export const campusRoutes = { 'campus-join': ['POST', join], 'campus-start': ['POST', start], 'campus-prefs': ['POST', prefs], 'campus-checkout': ['POST', checkout], 'admin-campus': ['GET', list] };
