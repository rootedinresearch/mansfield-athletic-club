// Automatic welcome email, sent from the club's AgentMail inbox so members can
// simply reply with their mile screenshot.
export const PROOF_DAYS = 14;
export const DEFAULT_INBOX = 'pickupgames@agentmail.to';

export function proofDeadline(from = new Date()) {
  const d = new Date(from.getTime() + PROOF_DAYS * 86400000);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
}

export const SITE_URL = 'https://mansfield-athletic-club.vercel.app';

export function welcomeEmail({ name, deadline, siteUrl = SITE_URL }) {
  const first = (name || 'Athlete').split(' ')[0];
  const subject = 'Welcome to Mansfield Athletic Club — reply with your mile screenshot';
  const text = [
    `${first},`,
    '',
    'Your Founding Roster spot is reserved. Welcome to Mansfield Athletic Club.',
    '',
    'To earn your verified Badass Badge, reply to this email with your sub-13:00 mile screenshot (Strava, Apple Fitness, or Garmin).',
    'Only members who show a 13-minute mile get the badge on their profile. Your membership stays active either way.',
    '',
    'The standard: get active 2x per month on average. A pickup game counts. If you\'re out, active, and moving about twice a month, that\'s the goal — we don\'t want you sitting on your couch. It won\'t always be perfect, but the idea is you find two things to do each month, whether you work out on your own or join one of our community events. Find something to do twice.',
    '',
    `We are still looking for Captains to schedule games. Want to host? Add Captain to your membership: ${siteUrl}/portal`,
    '',
    'Show the mile. Wear the badge.',
    '',
    '— Mansfield Athletic Club • 76063',
  ].join('\n');
  const html = renderWelcomeHtml({ first, deadline, siteUrl });
  return { subject, text, html };
}

// Branded HTML in the site's palette (void #08080A, card #111114, edge #232329, bone #F4F4F6,
// ash #9A9AA3, gold #D9A441) and fonts (Oswald display, Inter body, with safe fallbacks).
// The site's logo is a gold square + wordmark (no image file), so it's rebuilt in HTML.
function renderWelcomeHtml({ first, deadline, siteUrl }) {
  const e = escapeHtml;
  const display = "font-family:Oswald,'Arial Narrow',Arial,sans-serif;text-transform:uppercase;font-weight:700;";
  const body = "font-family:Inter,Helvetica,Arial,sans-serif;";
  const li = (n, t) => `<tr><td style="padding:6px 0;${body}font-size:14px;line-height:1.5;color:#F4F4F6;"><span style="${display}color:#D9A441;letter-spacing:1px;margin-right:6px;">${n}.</span>${t}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Oswald:wght@600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#08080A;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#08080A;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#111114;border:1px solid #232329;">
<tr><td style="padding:18px 24px;border-bottom:1px solid #232329;">
<a href="${e(siteUrl)}" style="text-decoration:none;"><span style="display:inline-block;width:10px;height:10px;background:#D9A441;margin-right:10px;vertical-align:middle;"></span><span style="${display}font-size:18px;letter-spacing:2.5px;color:#F4F4F6;vertical-align:middle;">Mansfield Athletic Club</span><span style="${display}font-size:11px;letter-spacing:2px;color:#D9A441;border:1px solid #6b5326;padding:2px 6px;margin-left:10px;vertical-align:middle;">76063</span></a>
</td></tr>
<tr><td><img src="${e(siteUrl)}/assets/park%20running.jpg" alt="Men running together on a park trail" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0;filter:grayscale(40%);"></td></tr>
<tr><td style="padding:26px 24px 8px;">
<div style="display:inline-block;${display}font-size:11px;letter-spacing:2.5px;color:#D9A441;border:1px solid #D9A441;background:rgba(217,164,65,0.12);padding:4px 10px;">&#10003; Roster Spot Reserved</div>
<h1 style="margin:14px 0 6px;${display}font-size:32px;line-height:1.1;color:#F4F4F6;">You're In, <span style="color:#D9A441;">${e(first)}</span>.</h1>
<p style="margin:0 0 18px;${body}font-size:14px;line-height:1.6;color:#9A9AA3;">Welcome to Mansfield Athletic Club. Your Founding Roster spot is reserved.</p>
</td></tr>
<tr><td style="padding:0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#08080A;border:1px solid #232329;"><tr><td style="padding:16px 18px;">
<div style="${display}font-size:11px;letter-spacing:2.5px;color:#D9A441;margin-bottom:8px;">Earn Your Badass Badge</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${li('01', 'Reply to this email.')}
${li('02', 'Attach your sub-13:00 mile screenshot from Strava, Apple Fitness, or Garmin.')}
${li('03', 'We verify it and add the Badass Badge to your profile. Only members who show a 13-minute mile get it.')}
</table></td></tr></table></td></tr>
<tr><td style="padding:18px 24px 6px;${body}font-size:13px;line-height:1.6;color:#9A9AA3;">The standard: get active 2x per month on average. A pickup game counts. If you&rsquo;re out, active, and moving about twice a month, that&rsquo;s the goal &mdash; we don&rsquo;t want you sitting on your couch. It won&rsquo;t always be perfect, but the idea is you find two things to do each month, whether you work out on your own or join one of our community events. Find something to do twice.</td></tr>
<tr><td style="padding:6px 24px 8px;${body}font-size:13px;line-height:1.6;color:#F4F4F6;">We are still looking for Captains to schedule games. Want to host?</td></tr>
<tr><td style="padding:4px 24px 18px;"><a href="${e(siteUrl)}/portal" style="display:inline-block;background:#D9A441;color:#08080A;${display}font-size:13px;letter-spacing:2px;padding:13px 24px;text-decoration:none;">Become a Captain</a></td></tr>
<tr><td style="padding:10px 24px 26px;"><div style="${display}font-size:12px;letter-spacing:3px;color:#D9A441;">Show The Mile. Wear The Badge.</div></td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #232329;${body}font-size:11px;color:#9A9AA3;"><span style="${display}letter-spacing:2px;color:#F4F4F6;">Mansfield Athletic Club &bull; 76063</span><br>Compete For Fun. Against Former Athletes, Not Beginners.</td></tr>
</table></td></tr></table></body></html>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Guard rails: WELCOME_EMAIL_DISABLED=1 turns sending off; WELCOME_EMAIL_ALLOWLIST
// (comma-separated emails or @domains) restricts sending, e.g. on preview deploys.
export function mayEmail(email, env = process.env) {
  if (!env.AGENTMAIL_API_KEY_MAC || env.WELCOME_EMAIL_DISABLED === '1') return false;
  if (/@example\.(com|org|net)$/i.test(email)) return false;
  const allow = (env.WELCOME_EMAIL_ALLOWLIST || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!allow.length) return true;
  return allow.some(a => (a.startsWith('@') ? email.endsWith(a) : email === a));
}

export async function sendWelcomeEmail({ name, email }, env = process.env, fetchImpl = fetch) {
  if (!mayEmail(email, env)) return { sent: false, skipped: true };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_INBOX;
  let { subject, text, html } = welcomeEmail({ name, deadline: proofDeadline() });
  // An owner-edited welcome email (admin Emails tab) replaces the built-in copy. The import is lazy to avoid a cycle.
  if (env.DATABASE_URL) {
    try {
      const { neon } = await import('@neondatabase/serverless');
      const { loadTemplate, render, toHtml, toPlain } = await import('./email-templates.mjs');
      const t = await loadTemplate(neon(env.DATABASE_URL), 'welcome');
      if (t.custom) {
        const vars = { first: (name || 'Athlete').split(' ')[0], deadline: proofDeadline() };
        subject = render(t.subject, vars); const raw = render(t.text, vars); text = toPlain(raw); html = toHtml(raw);
      }
    } catch { console.error('Welcome template failed'); }
  }
  const response = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.AGENTMAIL_API_KEY_MAC}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: [email], subject, text, html, labels: ['welcome'] }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`AgentMail send failed (${response.status})`);
  return { sent: true };
}
