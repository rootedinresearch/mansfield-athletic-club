// Lead email series: a short run of emails to people who filled in the join form but have not paid, until they join.
// Off until the owner turns it on in /admin (Funnel). Stops the moment the lead pays, unsubscribes, or the series ends.
// Pure state logic first (what has been sent, what is next, how many days away); the sender and queries below.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { sendMail, siteUrl } from './mailer.mjs';
import { loadTemplate, render, toHtml, plainText } from './email-templates.mjs';

const HOUR = 3600000, DAY = 24 * HOUR;
// afterHours: how long after the lead was created the email is due. `badge` is the label under the icon in /admin.
export const SERIES = [
  { n: 1, key: 'lead-series-1', afterHours: 1, badge: 'Finish signup', icon: '🏁' },
  { n: 2, key: 'lead-series-2', afterHours: 48, badge: 'What you join', icon: '📍' },
  { n: 3, key: 'lead-series-3', afterHours: 120, badge: 'Your team', icon: '🤝' },
  { n: 4, key: 'lead-series-4', afterHours: 216, badge: 'Still open', icon: '⏳' },
  { n: 5, key: 'lead-series-5', afterHours: 336, badge: 'Last note', icon: '👋' },
];
export const MIN_GAP_HOURS = 20;        // never two series emails inside ~a day
export const STALE_AFTER_HOURS = 72;    // a step overdue by more than this is skipped, so old leads are not flooded when the series is turned on
export const MAX_AGE_DAYS = 40;         // leads older than this are not enrolled
export const PER_RUN = 25;

// ---- unsubscribe (HMAC over the lead; the link opens a page and the change is a POST, so mail scanners cannot unsubscribe anyone) ----
const secret = env => env.EVENT_LINK_SECRET || env.DATABASE_URL || '';
export const leadUnsubToken = (env, id) => createHmac('sha256', secret(env)).update(`leadunsub.${id}`).digest('base64url');
export function verifyLeadUnsubToken(env, id, token) {
  if (!secret(env) || typeof token !== 'string' || !id) return false;
  const a = Buffer.from(leadUnsubToken(env, id)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---- state ----
// The club runs on Texas time; the daily cron sends in the morning, so "days" are counted as calendar days in Texas.
const TZ = 'America/Chicago';
const ctDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const dayNum = d => { const [y, m, dd] = ctDay(d).split('-').map(Number); return Date.UTC(y, m - 1, dd) / DAY; };
// The daily run (vercel.json cron, 13:00 UTC): a step that is not overdue goes out at the first run on or after its due time.
export const CRON_HOUR_UTC = 13;
const nextRun = ms => { const d = new Date(ms), r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), CRON_HOUR_UTC); return r >= ms ? r : r + DAY; };
// Midnight at the start of tomorrow in Texas, as a Date. This is when a freshly switched-on series starts.
export function startOfTomorrowCT(now = new Date()) {
  const [y, m, d] = ctDay(new Date(now.getTime() + DAY)).split('-').map(Number);
  for (const off of [5, 6]) { const t = new Date(Date.UTC(y, m - 1, d, off)); if (ctDay(t) === `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` && ctDay(new Date(t.getTime() - HOUR)) !== ctDay(t)) return t; }
  return new Date(Date.UTC(y, m - 1, d, 6));
}

// lead: { created, paid, unsubscribed, qualified }; sent: [{ n, sentAt }]. Returns what the badge bar needs.
// startAt: the series does not send anything before this moment (a lead's clock still runs from when they signed up, so a step whose
// day has already passed goes out on the first day, and later steps keep their original day). Every unsent step gets its own projected date.
export function seriesState({ lead, sent = [], now = new Date(), enabled = false, startAt = null }) {
  const created = new Date(lead.created).getTime(), t = now.getTime();
  const start = startAt ? new Date(startAt).getTime() : 0, t0 = Math.max(t, start);
  const sentBy = new Map(sent.map(s => [s.n, new Date(s.sentAt).getTime()]));
  const lastSent = sent.length ? Math.max(...sent.map(s => new Date(s.sentAt).getTime())) : null;
  const steps = SERIES.map(s => ({ n: s.n, badge: s.badge, icon: s.icon, key: s.key, day: Math.round(s.afterHours / 24), state: sentBy.has(s.n) ? 'sent' : 'later', sentAt: sentBy.has(s.n) ? new Date(sentBy.get(s.n)).toISOString() : null, dueAt: null, days: null, in: '' }));
  if (lead.paid) return { status: 'joined', steps, next: null };
  if (lead.unsubscribed) return { status: 'unsubscribed', steps, next: null };
  if (lead.qualified === false) return { status: 'not-eligible', steps, next: null };
  if (t - created > MAX_AGE_DAYS * DAY && !sent.length) return { status: 'too-old', steps, next: null };
  let next = null, prev = lastSent;
  for (const s of SERIES) {
    if (sentBy.has(s.n)) continue;
    const dueBase = created + s.afterHours * HOUR;
    if (!next && t0 - dueBase > STALE_AFTER_HOURS * HOUR) { steps[s.n - 1].state = 'skipped'; continue; }
    const raw = Math.max(dueBase, start, prev == null ? 0 : prev + MIN_GAP_HOURS * HOUR);
    const due = raw <= t ? raw : nextRun(raw); // the series only sends when the daily run happens
    const st = steps[s.n - 1];
    st.dueAt = new Date(due).toISOString(); st.days = Math.max(0, dayNum(new Date(due)) - dayNum(now)); st.in = inText({ dueAt: st.dueAt }, now);
    if (!next) { next = { n: s.n, key: s.key, badge: s.badge, dueAt: st.dueAt, days: st.days, due: raw <= t }; st.state = 'next'; }
    prev = due;
  }
  if (!next) return { status: 'done', steps, next: null };
  return { status: enabled ? 'active' : 'paused', steps, next };
}

// "sending soon" when overdue, "today", "tomorrow", or "in 3 days" (calendar days, Texas time).
export function inText(next, now = new Date()) {
  if (!next) return '';
  const due = new Date(next.dueAt);
  if (due.getTime() <= now.getTime()) return 'sending soon';
  const d = dayNum(due) - dayNum(now);
  return d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`;
}

// A first email the owner sent by hand before the series existed counts as email 1 of the series.
export const withLegacyFirst = (sent, legacyAt) => {
  const list = Array.isArray(sent) ? sent : [];
  return legacyAt && !list.some(s => s.n === 1) ? [{ n: 1, sentAt: legacyAt }, ...list] : list;
};

// ---- settings ----
export async function seriesSettings(sql) {
  try { const r = (await sql`SELECT enabled, starts_at FROM lead_series_settings WHERE id = 1`)[0]; return { enabled: r?.enabled === true, startsAt: r?.starts_at ? new Date(r.starts_at) : null }; } catch { return { enabled: false, startsAt: null }; }
}
export async function seriesEnabled(sql) { return (await seriesSettings(sql)).enabled; }
// Turning it on starts the clock tomorrow morning (the daily run), never today. Turning it off keeps nothing pending.
export async function setSeriesEnabled(sql, on, now = new Date()) {
  const starts = on ? startOfTomorrowCT(now).toISOString() : null;
  await sql`INSERT INTO lead_series_settings (id, enabled, starts_at, updated_at) VALUES (1, ${Boolean(on)}, ${starts}, now())
    ON CONFLICT (id) DO UPDATE SET enabled = ${Boolean(on)}, starts_at = ${starts}, updated_at = now()`;
}

// ---- the email itself ----
export const footer = (env, id) => {
  const base = siteUrl(env), url = `${base}/api/events?action=lead-unsubscribe&m=${encodeURIComponent(id)}&t=${encodeURIComponent(leadUnsubToken(env, id))}`;
  return { url, text: `\n\n--\nYou are getting this because you started joining Mansfield Athletic Club. Stop these emails: ${url}\nMansfield Athletic Club, Mansfield, TX 76063`,
    html: `<p style="margin:18px 0 0;font-size:12px;color:#9a9aa5;line-height:1.5">You are getting this because you started joining Mansfield Athletic Club. <a href="${url}" style="color:#9a9aa5">Stop these emails</a>.<br>Mansfield Athletic Club, Mansfield, TX 76063</p>` };
};

export async function buildSeriesEmail(sql, step, lead, env = process.env) {
  const tpl = await loadTemplate(sql, step.key);
  const vars = { first: String(lead.name || '').trim().split(/\s+/)[0] || 'there', link: `${siteUrl(env)}/api/pay?r=${encodeURIComponent(lead.requestId)}`, about: `${siteUrl(env)}/about` };
  const raw = render(tpl.text, vars), f = footer(env, lead.id);
  return { subject: render(tpl.subject, vars), text: plainText(raw) + f.text, html: toHtml(raw).replace('<div style="border-top', f.html + '<div style="border-top'), logged: raw.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '[$1 button]') };
}

// Send whatever is due. Only on the live site, only when switched on. Each (lead, step) is claimed in the database before sending,
// so overlapping runs cannot send twice; a failed send leaves a 'failed' row and is retried on the next run.
export async function runLeadSeries(sql, env = process.env, fetchImpl = fetch, now = new Date()) {
  if (env.VERCEL_ENV !== 'production') return 0;
  const cfg = await seriesSettings(sql);
  if (!cfg.enabled || (cfg.startsAt && now < cfg.startsAt)) return 0;
  const rows = await sql`SELECT r.id, r.full_name, r.email, r.request_id, r.created_at, r.qualified,
      coalesce((SELECT json_agg(json_build_object('n', e.series_step, 'sentAt', e.sent_at)) FROM lead_emails e
        WHERE e.roster_signup_id = r.id AND e.series_step IS NOT NULL
          AND (e.status IN ('sent', 'pending') OR e.sent_at > now() - interval '1 hour')), '[]'::json) AS sent,
      (SELECT min(e.sent_at) FROM lead_emails e WHERE e.roster_signup_id = r.id AND e.series_step IS NULL AND e.status = 'sent') AS legacy_sent
    FROM roster_signups r
    WHERE coalesce(r.payment_status, '') <> 'paid' AND r.environment = 'production' AND r.series_unsubscribed_at IS NULL AND r.qualified IS NOT FALSE
      AND r.request_id IS NOT NULL AND r.created_at > now() - (${MAX_AGE_DAYS} || ' days')::interval
    ORDER BY r.created_at DESC LIMIT 500`;
  let sent = 0;
  for (const r of rows) {
    if (sent >= PER_RUN) break;
    const st = seriesState({ lead: { created: r.created_at, paid: false, unsubscribed: false, qualified: r.qualified }, sent: withLegacyFirst(r.sent, r.legacy_sent), now, enabled: true, startAt: cfg.startsAt });
    if (st.status !== 'active' || !st.next?.due) continue;
    const step = SERIES[st.next.n - 1];
    try {
      const claim = await sql`INSERT INTO lead_emails (roster_signup_id, from_address, to_address, subject, body_text, status, series_step)
        VALUES (${r.id}, ${env.AGENTMAIL_INBOX_ID || 'club inbox'}, ${r.email}, ${'(sending)'}, ${''}, 'pending', ${step.n})
        ON CONFLICT DO NOTHING RETURNING id`;
      if (!claim[0]) continue;
      const mail = await buildSeriesEmail(sql, step, { id: r.id, name: r.full_name, requestId: r.request_id }, env);
      let status = 'sent', error = null;
      try {
        const res = await sendMail({ to: r.email, subject: mail.subject, text: mail.text, html: mail.html, labels: ['lead-series', `step-${step.n}`] }, env, fetchImpl);
        if (!res.sent) { status = 'skipped'; error = 'Email is not set up here.'; }
      } catch { status = 'failed'; error = 'Could not send.'; console.error('Lead series send failed'); }
      await sql`UPDATE lead_emails SET status = ${status}, error = ${error}, subject = ${mail.subject}, body_text = ${mail.logged}, sent_at = now() WHERE id = ${claim[0].id}`;
      if (status === 'sent') sent++;
    } catch { console.error('Lead series step failed'); }
  }
  return sent;
}

// Owner view: every lead in the series with the badge-bar data, soonest next email first, plus people who joined after getting a series email.
export async function funnelView(sql, now = new Date()) {
  const cfg = await seriesSettings(sql), enabled = cfg.enabled;
  // Off: show what would happen if it were switched on right now (it would start tomorrow). On: the real start.
  const startAt = enabled && cfg.startsAt ? cfg.startsAt : startOfTomorrowCT(now);
  const rows = await sql`SELECT r.id, r.full_name, r.email, r.created_at, r.qualified, r.payment_status, r.paid_at, r.series_unsubscribed_at,
      coalesce((SELECT json_agg(json_build_object('n', e.series_step, 'sentAt', e.sent_at)) FROM lead_emails e
        WHERE e.roster_signup_id = r.id AND e.series_step IS NOT NULL AND e.status = 'sent'), '[]'::json) AS sent,
      (SELECT min(e.sent_at) FROM lead_emails e WHERE e.roster_signup_id = r.id AND e.series_step IS NULL AND e.status = 'sent') AS legacy_sent
    FROM roster_signups r
    WHERE r.environment = 'production'
      AND ((coalesce(r.payment_status, '') <> 'paid' AND r.created_at > now() - (${MAX_AGE_DAYS} || ' days')::interval)
        OR (r.payment_status = 'paid' AND EXISTS (SELECT 1 FROM lead_emails e WHERE e.roster_signup_id = r.id AND e.series_step IS NOT NULL AND e.status = 'sent'
              AND r.paid_at > now() - interval '30 days')))
    ORDER BY r.created_at DESC LIMIT 400`;
  const leads = rows.map(r => {
    const sent = withLegacyFirst(r.sent, r.legacy_sent);
    const st = seriesState({ lead: { created: r.created_at, paid: r.payment_status === 'paid', unsubscribed: Boolean(r.series_unsubscribed_at), qualified: r.qualified }, sent, now, enabled, startAt });
    return { id: r.id, name: r.full_name, email: r.email, created: r.created_at, status: st.status, steps: st.steps, next: st.next ? { ...st.next, in: inText(st.next, now) } : null };
  });
  const rank = l => (l.status === 'active' || l.status === 'paused' ? 0 : l.status === 'joined' ? 1 : 2);
  leads.sort((a, b) => rank(a) - rank(b) || (a.next && b.next ? new Date(a.next.dueAt) - new Date(b.next.dueAt) : 0));
  const count = s => leads.filter(l => l.status === s).length;
  return { enabled, startsAt: startAt.toISOString(), series: SERIES.map(s => ({ n: s.n, badge: s.badge, icon: s.icon, day: Math.round(s.afterHours / 24) })),
    summary: { inSeries: count('active') + count('paused'), joined: count('joined'), unsubscribed: count('unsubscribed'), done: count('done'),
      sentTotal: leads.reduce((n, l) => n + l.steps.filter(s => s.state === 'sent').length, 0) }, leads };
}
