// First-party, aggregate-only counts of the cookie banner: banner_shown, consent_accept, consent_reject.
// Mounted by lib/account-api.mjs. Stores one counter per hour x event x page x device x source group; there is no
// per-visitor row, no IP, no user agent, no timestamp finer than the hour, and no ID of any kind.
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';

const sqlc = () => neon(process.env.DATABASE_URL);
export const EVENTS = ['banner_shown', 'consent_accept', 'consent_reject'];
// Fixed page list so a stranger posting random paths cannot create unlimited counter rows.
export const PAGES = ['/', '/join', '/about', '/contact', '/cancel', '/privacy', '/terms', '/waitlist', '/pickup-games-mansfield-tx'];
const META_SOURCES = new Set(['facebook', 'fb', 'instagram', 'ig', 'meta']);

// utm_source -> 'paid_social' (Meta ad links use utm_source=facebook), 'other' (any other utm_source) or 'none'.
export function sourceGroup(raw) {
  const s = String(raw ?? '').trim().toLowerCase().slice(0, 40);
  if (!s) return 'none';
  return META_SOURCES.has(s) ? 'paid_social' : 'other';
}

// Returns the only four fields we ever store, or null if the event is not one of ours.
export function cleanConsentEvent(body) {
  if (!body || typeof body !== 'object' || !EVENTS.includes(body.event)) return null;
  let path = String(body.path ?? '/').split(/[?#]/)[0].toLowerCase().replace(/\.html$/, '').replace(/\/+$/, '') || '/';
  if (!PAGES.includes(path)) path = 'other';
  return { event: body.event, path, device: body.device === 'mobile' ? 'mobile' : 'desktop', source: sourceGroup(body.source) };
}

async function record(request) {
  let body = null; try { body = JSON.parse(await request.text()); } catch { /* ignore */ }
  const e = cleanConsentEvent(body);
  if (e) {
    const sql = sqlc(), env = process.env.VERCEL_ENV || 'development';
    await sql`INSERT INTO consent_counts (hour, event, path, device, source, environment, n)
      VALUES (date_trunc('hour', now()), ${e.event}, ${e.path}, ${e.device}, ${e.source}, ${env}, 1)
      ON CONFLICT (hour, event, path, device, source, environment) DO UPDATE SET n = consent_counts.n + 1`;
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

// rows: [{ day, path, source, event, n }] -> flat per-day rows for ALL pages/sources, each source group, each page, and page x source group.
// accept_rate = accepts / banner_shown, reject_rate = rejects / banner_shown, no_choice_rate = 1 - accept - reject (floored at 0).
// These are rates among banner views (landing views). Visitors who already chose, and Global Privacy Control visitors, never see the banner.
export function summarizeConsent(rows) {
  const acc = new Map();
  const add = (day, page, segment, event, n) => {
    const k = `${day}|${page}|${segment}`;
    const r = acc.get(k) || { date: day, page, segment, banner_shown: 0, accepts: 0, rejects: 0 };
    if (event === 'banner_shown') r.banner_shown += n; else if (event === 'consent_accept') r.accepts += n; else r.rejects += n;
    acc.set(k, r);
  };
  for (const r of rows) {
    const seg = r.source === 'paid_social' ? 'paid_social' : 'other';
    for (const page of ['ALL', r.path]) for (const segment of ['ALL', seg]) add(r.day, page, segment, r.event, Number(r.n));
  }
  return [...acc.values()].map(r => {
    const a = pct(r.accepts, r.banner_shown), j = pct(r.rejects, r.banner_shown);
    return { ...r, accept_rate_pct: a, reject_rate_pct: j, no_choice_rate_pct: a === null ? null : Math.max(0, Math.round((100 - a - j) * 10) / 10) };
  }).sort((x, y) => y.date.localeCompare(x.date) || (x.page === 'ALL' ? -1 : 0) - (y.page === 'ALL' ? -1 : 0) || x.page.localeCompare(y.page) || x.segment.localeCompare(y.segment));
}

export const CSV_COLUMNS = ['date', 'page', 'segment', 'banner_shown', 'accepts', 'rejects', 'accept_rate_pct', 'reject_rate_pct', 'no_choice_rate_pct'];
export const toCsv = (rows) => [CSV_COLUMNS.join(','), ...rows.map(r => CSV_COLUMNS.map(c => r[c] ?? '').join(','))].join('\n');

// Owner only. GET /api/account?action=admin-consent[&days=30][&format=csv]. Days are America/Chicago days. Production traffic only.
async function report(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return Response.json({ status: 'error', message: 'Please sign in.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const u = new URL(request.url);
  const days = Math.min(Math.max(parseInt(u.searchParams.get('days') || '30', 10) || 30, 1), 120);
  const rows = await sql`SELECT to_char((hour AT TIME ZONE 'America/Chicago')::date, 'YYYY-MM-DD') AS day, path, source, event, sum(n)::int AS n
    FROM consent_counts WHERE environment = 'production' AND hour > now() - make_interval(days => ${days})
    GROUP BY 1, 2, 3, 4`;
  const out = summarizeConsent(rows);
  if (u.searchParams.get('format') === 'csv') return new Response(toCsv(out), { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } });
  return Response.json({ status: 'ok', columns: CSV_COLUMNS, rows: out }, { headers: { 'Cache-Control': 'no-store' } });
}

export const consentRoutes = { 'consent-event': ['POST', record], 'admin-consent': ['GET', report] };
