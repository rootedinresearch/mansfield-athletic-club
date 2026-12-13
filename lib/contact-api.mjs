// "Ask us a question" form on the public pages. Emails the club inbox (AgentMail) with the person's basic info
// (the same facts as the join quiz) so the owner can reply directly. Mounted by lib/account-api.mjs.
import { createHash, randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { DEFAULT_INBOX, SITE_URL } from './welcome-email.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const PER_HOUR = 5;
const AGES = ['20s', '30s', '40s', '50s', '60s', '70s', '80s'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yn = v => (v === 'yes' || v === 'no' ? v : '');

export function cleanInquiry(input) {
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const email = String(input?.email ?? '').trim().toLowerCase();
  const phone = String(input?.phone ?? '').replace(/[^\d+()\-. ]/g, '').trim().slice(0, 25);
  const message = String(input?.message ?? '').replace(/\r/g, '').trim().slice(0, 1500);
  const gender = ['male', 'female'].includes(input?.gender) ? input.gender : '';
  const age = AGES.includes(input?.age) ? input.age : '';
  const textOk = yn(input?.textOk);
  if (!name) return { error: 'Add your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) return { error: 'Enter a valid email so we can reply.' };
  if (!message) return { error: 'Tell us what you would like to know.' };
  if (textOk === 'yes' && phone.replace(/\D/g, '').length < 10) return { error: 'Add your mobile number so we can text you, or choose No.' };
  return { name, email, phone, textOk, message, gender, age, local: yn(input?.local), athlete: yn(input?.athlete), page: String(input?.page ?? '').slice(0, 80) };
}

const ENROLL_URL = `${SITE_URL}/join?utm_source=website_question&utm_campaign=ask-form&welcome=ask`;
const DISPLAY = "font-family:Oswald,'Arial Narrow',Arial,sans-serif;text-transform:uppercase;font-weight:700;";
const BODY = "font-family:Inter,Helvetica,Arial,sans-serif;";

// Branded shell in the site palette (void #08080A, card #111114, edge #232329, bone #F4F4F6, ash #9A9AA3, gold #D9A441).
function shell(inner) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Oswald:wght@600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#08080A;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#08080A;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#111114;border:1px solid #232329;">
<tr><td style="padding:18px 24px;border-bottom:1px solid #232329;"><a href="${SITE_URL}" style="text-decoration:none;"><span style="display:inline-block;width:10px;height:10px;background:#D9A441;margin-right:10px;vertical-align:middle;"></span><span style="${DISPLAY}font-size:18px;letter-spacing:2.5px;color:#F4F4F6;vertical-align:middle;">Mansfield Athletic Club</span><span style="${DISPLAY}font-size:11px;letter-spacing:2px;color:#D9A441;border:1px solid #6b5326;padding:2px 6px;margin-left:10px;vertical-align:middle;">76063</span></a></td></tr>
${inner}
<tr><td style="padding:16px 24px;border-top:1px solid #232329;${BODY}font-size:12px;color:#9A9AA3;">Mansfield Athletic Club &bull; 76063</td></tr>
</table></td></tr></table></body></html>`;
}
const button = (href, label) => `<a href="${esc(href)}" style="display:inline-block;background:#D9A441;color:#08080A;${DISPLAY}font-size:14px;letter-spacing:2px;text-decoration:none;padding:14px 22px;border-radius:2px;">${esc(label)}</a>`;
const quote = m => `<div style="white-space:pre-wrap;background:#08080A;border:1px solid #232329;border-left:3px solid #D9A441;padding:14px 16px;${BODY}font-size:14px;line-height:1.55;color:#F4F4F6;">${esc(m)}</div>`;
const details = c => [['Name', c.name], ['Email', c.email], ['Phone', c.phone], ['OK to text', c.textOk === 'yes' ? 'Yes' : c.textOk === 'no' ? 'No' : ''], ['Gender', c.gender], ['Age', c.age],
  ['Lives or works near Mansfield', c.local], ['Played competitive sports', c.athlete], ['Page', c.page]].filter(([, v]) => v);

// To the club inbox. Replying: the Reply-To header is the asker, and the button opens a reply to them directly.
export function inquiryEmail(c) {
  const rows = details(c);
  const subject = `MAC question from ${c.name}`;
  const replySubject = 'Re: your question to Mansfield Athletic Club';
  const replyBody = `Hi ${c.name.split(' ')[0]},\n\n\n\n--- You asked ---\n${c.message}`;
  const mailto = `mailto:${encodeURIComponent(c.email).replace('%40', '@')}?subject=${encodeURIComponent(replySubject)}&body=${encodeURIComponent(replyBody)}`;
  const text = [`New question from the website`, '', c.message, '', '---', ...rows.map(([k, v]) => `${k}: ${v}`), '', `REPLY TO: ${c.name} <${c.email}> (answer them at this address, not the club inbox)`].join('\n');
  const html = shell(`<tr><td style="padding:24px 24px 8px;"><div style="display:inline-block;${DISPLAY}font-size:11px;letter-spacing:2.5px;color:#D9A441;border:1px solid #D9A441;padding:4px 10px;">New Question</div>
<h1 style="margin:14px 0 12px;${DISPLAY}font-size:28px;line-height:1.1;color:#F4F4F6;">${esc(c.name)} <span style="color:#D9A441;">asked</span></h1>${quote(c.message)}</td></tr>
<tr><td style="padding:16px 24px;"><table cellpadding="4" style="${BODY}font-size:14px;color:#F4F4F6;">${rows.map(([k, v]) => `<tr><td style="color:#9A9AA3;">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table></td></tr>
<tr><td style="padding:0 24px 24px;">${button(mailto, 'Reply to ' + c.name.split(' ')[0])}<p style="margin:12px 0 0;${BODY}font-size:12px;color:#9A9AA3;">Your reply goes to ${esc(c.email)}, not the club inbox.</p></td></tr>`);
  return { subject, text, html, replySubject };
}

// Branded confirmation to the asker, repeating their question, with the free-month enroll link.
export function confirmationEmail(c) {
  const first = c.name.split(' ')[0];
  const subject = 'We got your question | Mansfield Athletic Club';
  const text = [`${first},`, '', 'Your question reached Mansfield Athletic Club. Greg replies by email, usually within a day. Check your spam folder if you do not see it.', '', 'You asked:', c.message, '', `Want to try it? Your first month is free while the founding spots last, no code needed: ${ENROLL_URL}`, '', '— Mansfield Athletic Club • 76063'].join('\n');
  const html = shell(`<tr><td style="padding:24px 24px 8px;"><div style="display:inline-block;${DISPLAY}font-size:11px;letter-spacing:2.5px;color:#D9A441;border:1px solid #D9A441;background:rgba(217,164,65,0.12);padding:4px 10px;">&#10003; Question Received</div>
<h1 style="margin:14px 0 8px;${DISPLAY}font-size:30px;line-height:1.1;color:#F4F4F6;">Got It, <span style="color:#D9A441;">${esc(first)}</span>.</h1>
<p style="margin:0 0 16px;${BODY}font-size:14px;line-height:1.6;color:#9A9AA3;">Greg replies by email, usually within a day. Check your spam folder if you do not see the answer. You can reply to this email to add more.</p>
<div style="${DISPLAY}font-size:11px;letter-spacing:2.5px;color:#D9A441;margin-bottom:8px;">You Asked</div>${quote(c.message)}</td></tr>
<tr><td style="padding:20px 24px 24px;"><p style="margin:0 0 14px;${BODY}font-size:14px;line-height:1.6;color:#F4F4F6;">Want to try it while you wait? <strong>Your first month is free</strong> while the founding spots last. No code needed.</p>${button(ENROLL_URL, 'Enroll: first month free')}</td></tr>`);
  return { subject, text, html };
}

const inboxOf = env => env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
const post = (inbox, env, fetchImpl, payload) => fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
  method: 'POST', headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
});

// Owner copy goes to the club AgentMail inbox (CONTACT_INQUIRY_TO overrides; comma-separated allowed), Reply-To is the asker.
export async function sendInquiry(c, env = process.env, fetchImpl = fetch) {
  if (!env.AGENTMAIL_API_KEY_MAC) return { sent: false, skipped: true };
  const inbox = inboxOf(env);
  const to = (env.CONTACT_INQUIRY_TO || inbox).split(',').map(s => s.trim()).filter(Boolean);
  const { subject, text, html } = inquiryEmail(c);
  const tag = env.VERCEL_ENV && env.VERCEL_ENV !== 'production' ? '[TEST] ' : '';
  const r = await post(inbox, env, fetchImpl, { to, subject: tag + subject, text, html, reply_to: [c.email], labels: ['website-question'] });
  if (!r.ok) throw new Error(`AgentMail inquiry failed (${r.status})`);
  return { sent: true };
}

// Best effort: a failed confirmation never fails the submission.
export async function sendConfirmation(c, env = process.env, fetchImpl = fetch) {
  if (!env.AGENTMAIL_API_KEY_MAC) return { sent: false, skipped: true };
  const inbox = inboxOf(env);
  const { subject, text, html } = confirmationEmail(c);
  const tag = env.VERCEL_ENV && env.VERCEL_ENV !== 'production' ? '[TEST] ' : '';
  const r = await post(inbox, env, fetchImpl, { to: [c.email], subject: tag + subject, text, html, reply_to: [inbox], labels: ['website-question-confirmation'] });
  return { sent: r.ok };
}

// The asker becomes a lead in the admin Leads tab (roster_signups, unpaid). Same email again: update that row instead of duplicating.
export async function saveLead(sql, c, env = process.env) {
  const environment = env.VERCEL_ENV || 'development';
  const smsOk = c.textOk === 'yes' && Boolean(c.phone);
  const answers = { source: 'website-question', gender: c.gender, age: c.age, local: c.local, athlete: c.athlete, question: c.message, textOk: c.textOk };
  const reason = ('Question: ' + c.message.replace(/\s+/g, ' ')).slice(0, 400);
  const [row] = await sql`SELECT id FROM roster_signups WHERE email = ${c.email} AND environment = ${environment} ORDER BY created_at DESC LIMIT 1`;
  if (row) {
    await sql`UPDATE roster_signups SET
      phone = CASE WHEN coalesce(phone, '') = '' THEN ${c.phone} ELSE phone END,
      sms_consent = (sms_consent OR ${smsOk}),
      sms_consent_at = CASE WHEN ${smsOk} AND sms_consent_at IS NULL THEN now() ELSE sms_consent_at END,
      quiz_reasons = CASE WHEN coalesce(quiz_reasons, '') = '' THEN ${reason} ELSE left(quiz_reasons || ' | ' || ${reason}, 900) END,
      quiz_answers = coalesce(quiz_answers, '{}'::jsonb) || ${JSON.stringify({ lastQuestion: c.message, askedAt: new Date().toISOString() })}::jsonb
      WHERE id = ${row.id}`;
    return { id: row.id, inserted: false };
  }
  const [r] = await sql`INSERT INTO roster_signups (request_id, full_name, phone, email, competitions, utm_source, utm_campaign, page_url, rules_confirmed, environment,
      quiz_answers, qualified, quiz_reasons, sms_consent, sms_consent_at)
    VALUES (${randomUUID()}, ${c.name}, ${c.phone}, ${c.email}, 'Website question', 'website_question', 'ask-form', ${c.page || ''}, false, ${environment},
      ${JSON.stringify(answers)}::jsonb, ${null}, ${reason}, ${smsOk}, ${smsOk ? new Date().toISOString() : null}) RETURNING id`;
  return { id: r.id, inserted: true };
}

async function allowed(request, sql) {
  const ip = (request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  if (!ip) return true;
  const hash = createHash('sha256').update(`${process.env.EVENT_LINK_SECRET || ''}|ask|${ip}`).digest('hex');
  const [row] = await sql`SELECT count(*)::int AS n FROM signup_attempts WHERE ip_hash = ${hash} AND at > now() - interval '1 hour'`;
  if (row.n >= PER_HOUR) return false;
  await sql`INSERT INTO signup_attempts (ip_hash) VALUES (${hash})`;
  return true;
}

async function ask(request) {
  let body = {}; try { body = JSON.parse(await request.text()); } catch { /* empty */ }
  if (body.website) return reply({ status: 'ok' }); // honeypot: pretend it worked
  const c = cleanInquiry(body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  const sql = neon(process.env.DATABASE_URL);
  if (!(await allowed(request, sql))) return reply({ status: 'error', message: 'Too many messages. Please try again in an hour.' }, 429);
  let saved = false;
  try { await saveLead(sql, c); saved = true; } catch { console.error('Question lead save failed'); }
  let sent = false;
  try { sent = (await sendInquiry(c)).sent; } catch { /* handled below */ }
  if (!sent && !saved) return reply({ status: 'error', message: 'We could not send that right now. Please try again, or email pickupgames@agentmail.to.' }, 502);
  try { await sendConfirmation(c); } catch { /* best effort */ }
  return reply({ status: 'ok' });
}

export const contactRoutes = { 'contact-inquiry': ['POST', ask] };
