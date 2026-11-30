// Automatic welcome email, sent from the club's AgentMail inbox so members can
// simply reply with their mile screenshot.
export const PROOF_DAYS = 14;
export const DEFAULT_INBOX = 'mansfield-athletic-club-76063@agentmail.to';

export function proofDeadline(from = new Date()) {
  const d = new Date(from.getTime() + PROOF_DAYS * 86400000);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
}

export function welcomeEmail({ name, deadline }) {
  const first = (name || 'Athlete').split(' ')[0];
  const subject = 'Welcome to Mansfield Athletic Club — reply with your mile screenshot';
  const text = [
    `${first},`,
    '',
    'Your Founding Roster spot is reserved. Welcome to Mansfield Athletic Club.',
    '',
    `To lock it in, reply to this email with your sub-13:00 mile screenshot (Strava, Apple Fitness, or Garmin) within ${PROOF_DAYS} days — by ${deadline}.`,
    'Spots without a screenshot by then are released to the next guy on the list.',
    '',
    'The standard: 2 workouts a week on your own time. The club doesn\'t schedule them. A pickup game can count as one, but doesn\'t have to.',
    '',
    'No receipts, no entry.',
    '',
    '— Mansfield Athletic Club • 76063',
  ].join('\n');
  const html = `<p>${escapeHtml(first)},</p>
<p>Your Founding Roster spot is reserved. Welcome to Mansfield Athletic Club.</p>
<p><strong>To lock it in, reply to this email with your sub-13:00 mile screenshot</strong> (Strava, Apple Fitness, or Garmin) within ${PROOF_DAYS} days &mdash; by <strong>${escapeHtml(deadline)}</strong>.<br>Spots without a screenshot by then are released to the next guy on the list.</p>
<p>The standard: 2 workouts a week on your own time. The club doesn&rsquo;t schedule them. A pickup game can count as one, but doesn&rsquo;t have to.</p>
<p>No receipts, no entry.</p>
<p>&mdash; Mansfield Athletic Club &bull; 76063</p>`;
  return { subject, text, html };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Guard rails: WELCOME_EMAIL_DISABLED=1 turns sending off; WELCOME_EMAIL_ALLOWLIST
// (comma-separated emails or @domains) restricts sending, e.g. on preview deploys.
export function mayEmail(email, env = process.env) {
  if (!env.AGENTMAIL_API_KEY || env.WELCOME_EMAIL_DISABLED === '1') return false;
  if (/@example\.(com|org|net)$/i.test(email)) return false;
  const allow = (env.WELCOME_EMAIL_ALLOWLIST || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!allow.length) return true;
  return allow.some(a => (a.startsWith('@') ? email.endsWith(a) : email === a));
}

export async function sendWelcomeEmail({ name, email }, env = process.env, fetchImpl = fetch) {
  if (!mayEmail(email, env)) return { sent: false, skipped: true };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
  const { subject, text, html } = welcomeEmail({ name, deadline: proofDeadline() });
  const response = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: [email], subject, text, html, labels: ['welcome'] }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`AgentMail send failed (${response.status})`);
  return { sent: true };
}
