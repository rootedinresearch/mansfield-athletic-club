import { sendMail } from './mailer.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function wrap(title, intro, link, cta, foot) {
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:520px;margin:auto;background:#111114;border:1px solid #232329;padding:24px"><div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div><h2 style="margin:12px 0;text-transform:uppercase">${esc(title)}</h2><p style="color:#C9C9D1;line-height:1.5">${esc(intro)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 18px;text-decoration:none;font-weight:700;text-transform:uppercase">${esc(cta)}</a></p><p style="color:#9A9AA3;font-size:12px;line-height:1.5">${esc(foot)}<br>Or paste this link: ${esc(link)}</p></div></div>`;
  const text = `${title}\n\n${intro}\n\n${cta}: ${link}\n\n${foot}`;
  return { html, text };
}

export function inviteEmail({ name, link, captain = true }) {
  const first = (name || (captain ? 'Captain' : 'Athlete')).split(' ')[0];
  const { html, text } = wrap(captain ? 'Open your Captain account' : 'Open your member account', captain ? `${first}, thanks for joining as a Club Captain. Tap the button to log in, schedule pickup events for the club, and RSVP to games. No password needed.` : `${first}, welcome to the club. Tap the button to log in, see upcoming pickup games (times and locations are members-only) and RSVP. No password needed.`, link, 'Log me in', 'This link works for 7 days. After that, request a new login link any time from the login page. If you didn\'t sign up, ignore this email.');
  return { subject: captain ? 'Your Mansfield Athletic Club Captain login link' : 'Your Mansfield Athletic Club login link', html, text };
}

export function magicEmail({ first, link }) {
  const { html, text } = wrap('Your login link', `${first || 'Hi'}, tap the button to log in to Mansfield Athletic Club. No password needed.`, link, 'Log me in', 'This link works for 15 minutes and can be used once. If you didn\'t ask for it, ignore this email and nothing happens.');
  return { subject: 'Your Mansfield Athletic Club login link', html, text };
}

export function resetEmail({ link }) {
  const { html, text } = wrap('Set your password', 'Use the button below to choose a password for your member login.', link, 'Reset password', 'This link works for 1 hour and can be used once. If you didn\'t ask for this, ignore this email; your password hasn\'t changed.');
  return { subject: 'Reset your Mansfield Athletic Club password', html, text };
}

// Nudge for members who paid but never set a password (sent by the daily cron, twice at most).
export function reminderEmail({ name, link }) {
  const first = (name || 'Athlete').split(' ')[0];
  const { html, text } = wrap('Finish setting up your login', `${first}, you are on the roster but have not logged in yet. Your login is how you RSVP to games, share your 10 free trials with friends, and add your profile photo. It takes a minute.`, link, 'Log me in', 'No password needed. This new link works for 7 days. We are also still looking for Captains to schedule games; you can add Captain from your account.');
  return { subject: 'Finish setting up your Mansfield Athletic Club login', html, text };
}

export const sendReminder = (to, data, env, f) => sendMail({ to, ...reminderEmail(data), labels: ['setup-reminder'] }, env, f);
export const sendInvite = (to, data, env, f) => sendMail({ to, ...inviteEmail(data), labels: ['captain-invite'] }, env, f);
export const sendReset = (to, data, env, f) => sendMail({ to, ...resetEmail(data), labels: ['captain-reset'] }, env, f);
export const sendMagic = (to, data, env, f) => sendMail({ to, ...magicEmail(data), labels: ['magic-login'] }, env, f);
