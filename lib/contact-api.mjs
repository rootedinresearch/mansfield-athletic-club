// "Ask us a question" form on the public pages. Emails the club inbox (AgentMail) with the person's basic info
// (the same facts as the join quiz) so the owner can reply directly. Mounted by lib/account-api.mjs.
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { DEFAULT_INBOX } from './welcome-email.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const PER_HOUR = 5;
const AGES = ['20s', '30s', '40s', '50s', '60s'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yn = v => (v === 'yes' || v === 'no' ? v : '');

export function cleanInquiry(input) {
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const email = String(input?.email ?? '').trim().toLowerCase();
  const phone = String(input?.phone ?? '').replace(/[^\d+()\-. ]/g, '').trim().slice(0, 25);
  const message = String(input?.message ?? '').replace(/\r/g, '').trim().slice(0, 1500);
  const gender = ['male', 'female'].includes(input?.gender) ? input.gender : '';
  const age = AGES.includes(input?.age) ? input.age : '';
  if (!name) return { error: 'Add your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) return { error: 'Enter a valid email so we can reply.' };
  if (!message) return { error: 'Tell us what you would like to know.' };
  return { name, email, phone, message, gender, age, local: yn(input?.local), athlete: yn(input?.athlete), page: String(input?.page ?? '').slice(0, 80) };
}

export function inquiryEmail(c) {
  const rows = [['Name', c.name], ['Email', c.email], ['Phone', c.phone], ['Gender', c.gender], ['Age', c.age],
    ['Lives or works near Mansfield', c.local], ['Played competitive sports', c.athlete], ['Page', c.page]].filter(([, v]) => v);
  const subject = `MAC question from ${c.name}`;
  const text = [`New question from the website`, '', c.message, '', '---', ...rows.map(([k, v]) => `${k}: ${v}`), '', 'Reply to this email to answer them directly.'].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px"><h2 style="margin:0 0 12px">New question from the website</h2><p style="white-space:pre-wrap;background:#f6f6f6;padding:12px;border-radius:4px">${esc(c.message)}</p><table cellpadding="4">${rows.map(([k, v]) => `<tr><td style="color:#666">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table><p style="color:#666">Reply to this email to answer them directly.</p></div>`;
  return { subject, text, html };
}

// Goes to the club AgentMail inbox itself (CONTACT_INQUIRY_TO overrides; comma-separated allowed), replies go to the asker.
export async function sendInquiry(c, env = process.env, fetchImpl = fetch) {
  if (!env.AGENTMAIL_API_KEY_MAC) return { sent: false, skipped: true };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
  const to = (env.CONTACT_INQUIRY_TO || inbox).split(',').map(s => s.trim()).filter(Boolean);
  const { subject, text, html } = inquiryEmail(c);
  const tag = env.VERCEL_ENV && env.VERCEL_ENV !== 'production' ? '[TEST] ' : '';
  const r = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, subject: tag + subject, text, html, reply_to: [c.email], labels: ['website-question'] }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`AgentMail inquiry failed (${r.status})`);
  return { sent: true };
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
  if (!(await allowed(request, neon(process.env.DATABASE_URL)))) return reply({ status: 'error', message: 'Too many messages. Please try again in an hour.' }, 429);
  try {
    const r = await sendInquiry(c);
    if (!r.sent) return reply({ status: 'error', message: 'We could not send that right now. Please email pickupgames@agentmail.to.' }, 503);
  } catch {
    return reply({ status: 'error', message: 'We could not send that right now. Please try again, or email pickupgames@agentmail.to.' }, 502);
  }
  return reply({ status: 'ok' });
}

export const contactRoutes = { 'contact-inquiry': ['POST', ask] };
