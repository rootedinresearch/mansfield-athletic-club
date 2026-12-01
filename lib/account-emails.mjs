// Emails for member self-service: cancellation confirmation and email-address change.
import { sendMail } from './mailer.mjs';
import { formatWhen } from './events-core.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateOnly = d => new Date(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });

function wrap(title, paras, link, cta) {
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:520px;margin:auto;background:#111114;border:1px solid #232329;padding:24px">
<div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div><h2 style="margin:12px 0;text-transform:uppercase">${esc(title)}</h2>
${paras.map(p => `<p style="color:#C9C9D1;line-height:1.5">${esc(p)}</p>`).join('')}
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 18px;text-decoration:none;font-weight:700;text-transform:uppercase">${esc(cta)}</a></p><p style="color:#9A9AA3;font-size:12px">Or paste this link: ${esc(link)}</p>` : ''}</div></div>`;
  const text = [title, '', ...paras.flatMap(p => [p, '']), link ? `${cta}: ${link}` : ''].join('\n').trim();
  return { html, text };
}

export function cancelConfirmEmail({ first, accessEnds, removed, portalLink }) {
  const paras = [
    `${first}, your membership is set to end. You will not be charged again.`,
    accessEnds ? `You keep full access until ${dateOnly(accessEnds)}.` : 'Your access has ended.',
    removed > 0 ? `We removed you from ${removed} upcoming session${removed === 1 ? '' : 's'} that fall after that date.` : 'You are not signed up for any sessions after that date.',
    'Changed your mind? You can keep your membership any time before then from your portal.',
  ];
  return { subject: 'Your Mansfield Athletic Club membership is set to end', ...wrap('Membership canceled', paras, portalLink, 'Open my portal') };
}

export function emailChangeConfirmEmail({ first, link }) {
  const paras = [`${first}, confirm that this is your new email for Mansfield Athletic Club. Until you do, nothing changes.`, 'This link works for 1 hour and can be used once. If you did not ask for this, ignore this email.'];
  return { subject: 'Confirm your new Mansfield Athletic Club email', ...wrap('Confirm your new email', paras, link, 'Confirm new email') };
}

export function emailChangedNoticeEmail({ first, newEmail }) {
  const paras = [`${first}, the email on your Mansfield Athletic Club account was changed to ${newEmail}.`, 'If you did not make this change, reply to this message right away.'];
  return { subject: 'Your Mansfield Athletic Club email was changed', ...wrap('Email changed', paras) };
}

export const sendCancelConfirm = (to, data, env, f) => sendMail({ to, ...cancelConfirmEmail(data), labels: ['membership-cancel'] }, env, f);
export const sendEmailChangeConfirm = (to, data, env, f) => sendMail({ to, ...emailChangeConfirmEmail(data), labels: ['email-change'] }, env, f);
export const sendEmailChangedNotice = (to, data, env, f) => sendMail({ to, ...emailChangedNoticeEmail(data), labels: ['email-changed'] }, env, f);
export { formatWhen };
