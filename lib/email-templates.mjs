// Owner-editable email templates. Plain text with {{placeholders}}; the HTML version is generated from the text.
// A saved template overrides the built-in default; deleting it ("Reset") brings the default back.
import { welcomeEmail, SITE_URL } from './welcome-email.mjs';

export const MAX_SUBJECT = 200, MAX_BODY = 5000;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const welcomeDefault = welcomeEmail({ name: '{{first}}', deadline: '{{deadline}}' });

export const TEMPLATES = {
  'lead-followup': {
    name: 'Lead follow-up (Email button on the Leads tab)',
    placeholders: { first: 'First name', link: 'Personal link straight to checkout' },
    required: ['link'],
    defaults: {
      subject: 'Your spot on the Mansfield Athletic Club roster',
      text: 'Hi {{first}},\n\nYou started joining Mansfield Athletic Club and have not finished. The first 20 on the roster get their first month free. Finish and pay here: {{link}}\n\nGreg\nMansfield Athletic Club',
    },
    sample: { first: 'Marcus', link: `${SITE_URL}/api/pay?r=sample` },
  },
  welcome: {
    name: 'Welcome email (sent right after payment)',
    placeholders: { first: 'First name', deadline: 'Mile-proof deadline date' },
    required: [],
    defaults: { subject: welcomeDefault.subject, text: welcomeDefault.text },
    sample: { first: 'Marcus', deadline: 'December 19' },
  },
};

export const render = (template, vars) => String(template).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : ''));

// Simple on-brand HTML from the plain text: paragraphs, line breaks, clickable links.
export function toHtml(text) {
  const body = escapeHtml(text).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#D9A441">$1</a>')}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#08080A"><div style="max-width:560px;margin:0 auto;padding:28px 24px;background:#111114;color:#F4F4F6;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6">${body}<div style="border-top:1px solid #232329;margin-top:20px;padding-top:12px;font-size:11px;letter-spacing:2px;color:#D9A441">MANSFIELD ATHLETIC CLUB &bull; 76063</div></div></body></html>`;
}

export function cleanTemplate(key, input) {
  const t = TEMPLATES[key];
  if (!t) return { error: 'Unknown template.' };
  const subject = String(input?.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
  const text = String(input?.text ?? '').replace(/\r\n/g, '\n').trim();
  if (!subject) return { error: 'Add a subject.' };
  if (!text) return { error: 'Add a message.' };
  if (subject.length > MAX_SUBJECT) return { error: `Subject is over ${MAX_SUBJECT} characters.` };
  if (text.length > MAX_BODY) return { error: `Message is over ${MAX_BODY} characters.` };
  const used = [...(subject + ' ' + text).matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]);
  const unknown = used.find(k => !(k in t.placeholders));
  if (unknown) return { error: `{{${unknown}}} is not available here. Use: ${Object.keys(t.placeholders).map(k => `{{${k}}}`).join(', ')}.` };
  const missing = t.required.find(k => !used.includes(k));
  if (missing) return { error: `Keep {{${missing}}} in the message, it is the link people need.` };
  return { subject, text };
}

// The saved version if there is one, otherwise the default. Never throws: a database hiccup falls back to the default.
export async function loadTemplate(sql, key) {
  const t = TEMPLATES[key];
  try {
    const row = sql ? (await sql`SELECT subject, body_text, updated_at FROM email_templates WHERE key = ${key}`)[0] : null;
    if (row) return { subject: row.subject, text: row.body_text, custom: true, updatedAt: row.updated_at };
  } catch { console.error('Template load failed'); }
  return { subject: t.defaults.subject, text: t.defaults.text, custom: false, updatedAt: null };
}
