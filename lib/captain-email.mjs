import { sendMail } from './mailer.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function wrap(title, intro, link, cta, foot) {
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:520px;margin:auto;background:#111114;border:1px solid #232329;padding:24px"><div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div><h2 style="margin:12px 0;text-transform:uppercase">${esc(title)}</h2><p style="color:#C9C9D1;line-height:1.5">${esc(intro)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 18px;text-decoration:none;font-weight:700;text-transform:uppercase">${esc(cta)}</a></p><p style="color:#9A9AA3;font-size:12px;line-height:1.5">${esc(foot)}<br>Or paste this link: ${esc(link)}</p></div></div>`;
  const text = `${title}\n\n${intro}\n\n${cta}: ${link}\n\n${foot}`;
  return { html, text };
}

export function inviteEmail({ name, link, captain = true }) {
  const first = (name || (captain ? 'Captain' : 'Athlete')).split(' ')[0];
  const { html, text } = wrap(captain ? 'Set up your Captain login' : 'Set up your member login', captain ? `${first}, thanks for joining as a Club Captain. Set your password to log in, schedule pickup events for the club, and RSVP to games.` : `${first}, welcome to the club. Set your password to log in, see upcoming pickup games (times and locations are members-only) and RSVP.`, link, 'Set my password', 'This link works for 7 days and can be used once. If you didn\'t sign up, ignore this email.');
  return { subject: captain ? 'Set up your Mansfield Athletic Club Captain login' : 'Set up your Mansfield Athletic Club member login', html, text };
}

export function resetEmail({ link }) {
  const { html, text } = wrap('Set your password', 'Use the button below to choose a password for your member login.', link, 'Reset password', 'This link works for 1 hour and can be used once. If you didn\'t ask for this, ignore this email; your password hasn\'t changed.');
  return { subject: 'Reset your Mansfield Athletic Club password', html, text };
}

// Nudge for members who paid but never set a password (sent by the daily cron, twice at most).
export function reminderEmail({ name, link }) {
  const first = (name || 'Athlete').split(' ')[0];
  const { html, text } = wrap('Finish setting up your login', `${first}, you are on the roster but have not set your password yet. Your login is how you RSVP to games, share your 10 free trials with friends, and add your profile photo. It takes a minute.`, link, 'Set my password', 'This new link works for 7 days. We are also still looking for Captains to schedule games; you can add Captain from your account.');
  return { subject: 'Finish setting up your Mansfield Athletic Club login', html, text };
}

export const sendReminder = (to, data, env, f) => sendMail({ to, ...reminderEmail(data), labels: ['setup-reminder'] }, env, f);
export const sendInvite = (to, data, env, f) => sendMail({ to, ...inviteEmail(data), labels: ['captain-invite'] }, env, f);
export const sendReset = (to, data, env, f) => sendMail({ to, ...resetEmail(data), labels: ['captain-reset'] }, env, f);
