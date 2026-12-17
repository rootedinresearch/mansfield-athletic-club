// Early lead capture: the quiz result screen saves name + email the moment a qualified visitor enters them,
// before checkout, so an abandoned checkout still leaves a lead. Mounted by lib/account-api.mjs (action=quiz-lead).
// The same request id is reused by /api/signup, which later fills in the rest of the row.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { scoreQuiz, quizAnswerLines } from './qualify.mjs';
import { sendOwnerMessage } from './owner-alert.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const PER_HOUR = 20;
export const MIN_LEAD_MS = 1500;

export const DELIVERY = ['email', 'text', 'both'];
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

// Pure: returns { error } or { lead }. Only a qualified quiz is saved as a lead.
export function cleanQuizLead(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid request.' };
  const name = str(body.name, 200);
  const email = str(body.email, 320).toLowerCase();
  if (!name) return { error: 'Enter your name.' };
  if (!EMAIL_RE.test(email)) return { error: 'Enter a valid email address.' };
  if (!UUID_RE.test(str(body.requestId, 60))) return { error: 'Invalid request.' };
  const quiz = scoreQuiz(body.quiz, null);
  if (!quiz.qualified) return { error: 'Not qualified.' };
  const scheduleDelivery = DELIVERY.includes(body.scheduleDelivery) ? body.scheduleDelivery : 'email';
  const wantsText = scheduleDelivery !== 'email';
  const phone = wantsText ? str(body.phone, 80) : '';
  if (wantsText && phone.replace(/\D/g, '').length < 10) return { error: 'Enter your mobile number, or choose Email.' };
  if (wantsText && body.smsConsent !== true) return { error: 'Please agree to texts, or choose Email.' };
  return { lead: {
    requestId: body.requestId, name, email, quiz, scheduleDelivery, phone, smsConsent: wantsText,
    utmSource: str(body.utmSource, 200) || 'direct', utmCampaign: str(body.utmCampaign, 500),
    pageUrl: (() => { try { const u = new URL(str(body.pageUrl, 2000)); return u.origin + u.pathname; } catch { return ''; } })(),
  } };
}

async function allowed(request, sql) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`${process.env.EVENT_LINK_SECRET || ''}|ql|${ip}`).digest('hex');
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

// Owner alert for a new quiz lead: contact details, source, and every quiz answer (same lines as the checkout alert).
export function leadAlertText(l) {
  return `New lead (qualified, has not paid yet) — Mansfield Athletic Club\n\nName: ${l.name}\nEmail: ${l.email}\nSchedule by: ${l.scheduleDelivery}${l.phone ? ' (' + l.phone + ')' : ''}\nSource: ${l.utmSource}${l.utmCampaign ? ' / ' + l.utmCampaign : ''}\nMeets full profile: ${l.quiz.meetsProfile ? 'Yes' : 'No' + (l.quiz.reasons.length ? ' (' + l.quiz.reasons.join(',') + ')' : '')}\n\nQuiz answers:\n${quizAnswerLines(l.quiz.answers).join('\n')}`;
}

async function quizLead(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply({ status: 'error', message: 'Please use the signup page.' }, 403);
  let body = {}; try { body = JSON.parse(await request.text()); } catch { /* empty */ }
  if (body && typeof body.website === 'string' && body.website.trim()) return reply({ status: 'ok' }); // honeypot
  if (!(Number(body && body.elapsedMs) >= MIN_LEAD_MS)) return reply({ status: 'error', message: 'Please try again.' }, 400);
  const c = cleanQuizLead(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  if (!process.env.DATABASE_URL) return reply({ status: 'ok', saved: false });
  const sql = neon(process.env.DATABASE_URL);
  try {
    if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many tries. Please try again in an hour.' }, 429);
    const l = c.lead;
    const rows = await sql`
      INSERT INTO roster_signups
        (request_id, full_name, phone, email, competitions, utm_source, utm_campaign, page_url, rules_confirmed, environment,
         quiz_answers, qualified, meets_profile, quiz_reasons, payment_status, terms_accepted, schedule_delivery, sms_consent, sms_consent_at)
      VALUES (${l.requestId}, ${l.name}, ${l.phone}, ${l.email}, 'All Pickup Competitions', ${l.utmSource}, ${l.utmCampaign}, ${l.pageUrl}, false,
        ${process.env.VERCEL_ENV || 'development'}, ${JSON.stringify(l.quiz.answers)}::jsonb, ${l.quiz.qualified}, ${l.quiz.meetsProfile}, ${l.quiz.reasons.join(',')}, 'none', false, ${l.scheduleDelivery}, ${l.smsConsent}, ${l.smsConsent ? new Date().toISOString() : null})
      ON CONFLICT (request_id) DO UPDATE SET full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        schedule_delivery = EXCLUDED.schedule_delivery, sms_consent = EXCLUDED.sms_consent, sms_consent_at = EXCLUDED.sms_consent_at
        WHERE roster_signups.payment_status IS DISTINCT FROM 'paid'
      RETURNING id, (xmax = 0) AS inserted`;
    if (rows[0] && rows[0].inserted) {
      const tag = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production' ? '[TEST] ' : '';
      const text = leadAlertText(l);
      try { await sendOwnerMessage({ subject: `${tag}New MAC lead: ${l.name}`, text, html: `<pre style="font-family:Arial,sans-serif;font-size:14px">${text.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]))}</pre>` }); }
      catch { console.error('Lead alert failed'); }
    }
    return reply({ status: 'ok', saved: Boolean(rows[0]) });
  } catch {
    console.error('Quiz lead save failed');
    // Never block the visitor: checkout saves everything again on submit.
    return reply({ status: 'ok', saved: false });
  }
}

export const leadRoutes = { 'quiz-lead': ['POST', quizLead] };
