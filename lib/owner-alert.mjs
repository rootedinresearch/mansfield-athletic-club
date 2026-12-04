// Owner alert: emails the club owner when a new member's payment completes.
// Sent from the AgentMail project inbox to OWNER_ALERT_EMAIL (comma-separated allowed).
// Never sent to members; independent of the welcome-email allowlist.
import { DEFAULT_INBOX } from './welcome-email.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function ownerRecipients(env = process.env) {
  return (env.OWNER_ALERT_EMAIL || '').split(',').map(s => s.trim()).filter(Boolean);
}

export function ownerAlertEmail(m) {
  const plan = `${m.billing_period === 'annual' ? 'Annual' : 'Monthly'}${m.club_captain ? ' + Club Captain' : ''}`;
  const rows = [
    ['Name', m.full_name], ['Email', m.email], ['Phone', m.phone],
    ['Date of birth', m.date_of_birth ? String(m.date_of_birth).slice(0, 10) : ''],
    ['Plan', plan], ['Founding free month', m.founding_free_month_offered ? 'Yes' : 'No'],
    ['Qualified', m.qualified ? 'Yes' : 'No'], ['SMS consent', m.sms_consent ? 'Yes' : 'No'],
    ['Competitions', m.competitions], ['Source', [m.utm_source, m.utm_campaign].filter(Boolean).join(' / ')],
    ['Paid at', m.paid_at ? new Date(m.paid_at).toLocaleString('en-US', { timeZone: 'America/Chicago' }) + ' CT' : ''],
    ['Stripe customer', m.stripe_customer_id], ['Stripe subscription', m.stripe_subscription_id],
    ['Environment', m.environment],
  ].filter(([, v]) => v);
  const tag = m.environment && m.environment !== 'production' ? '[TEST] ' : '';
  const subject = `${tag}New MAC member: ${m.full_name} (${plan})`;
  const text = [`New subscription — Mansfield Athletic Club`, '', ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px"><h2 style="margin:0 0 12px">${esc(tag)}New subscription</h2><table cellpadding="4">${rows.map(([k, v]) => `<tr><td style="color:#666">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table></div>`;
  return { subject, text, html };
}

export async function sendOwnerMessage({ subject, text, html }, env = process.env, fetchImpl = fetch, labels = ['owner-alert']) {
  const to = ownerRecipients(env);
  if (!env.AGENTMAIL_API_KEY_MAC || !to.length) return { sent: false, skipped: true };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
  const r = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, subject, text, html, labels }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Owner alert failed (${r.status})`);
  return { sent: true };
}

export const sendOwnerAlert = (member, env = process.env, fetchImpl = fetch) => sendOwnerMessage(ownerAlertEmail(member), env, fetchImpl);
