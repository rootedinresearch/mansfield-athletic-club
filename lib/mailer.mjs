// Generic send from the club AgentMail inbox. Honors the same guard rails as the welcome email
// (disabled flag, allowlist for previews, never @example.com).
import { DEFAULT_INBOX, mayEmail, SITE_URL } from './welcome-email.mjs';

export const siteUrl = (env = process.env) => (env.SITE_URL || SITE_URL).replace(/\/$/, '');

export async function sendMail({ to, subject, text, html, labels = [] }, env = process.env, fetchImpl = fetch) {
  if (!mayEmail(to, env)) return { sent: false, skipped: true };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
  const r = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: [to], subject, text, html, labels }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`AgentMail send failed (${r.status})`);
  return { sent: true };
}
