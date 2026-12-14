import { formatWhen, mapsLink, unsubToken } from './events-core.mjs';
import { sendMail, siteUrl } from './mailer.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const card = (ev, link) => `<div style="border:1px solid #232329;background:#08080A;padding:16px;margin:12px 0">
<div style="color:#D9A441;text-transform:uppercase;letter-spacing:2px;font-size:12px">${esc(ev.sport)}</div>
<div style="font-size:18px;font-weight:700;margin:6px 0">${esc(formatWhen(ev.starts_at))}</div>
<div style="color:#C9C9D1;font-size:14px">${esc(ev.location_name)} &middot; <a href="${esc(mapsLink(ev.lat, ev.lng))}" style="color:#D9A441">Open map</a></div>
${ev.captain ? `<div style="color:#C9C9D1;font-size:13px;margin-top:6px">Captain: ${esc(ev.captain)}</div>` : ''}
${ev.notes ? `<div style="color:#9A9AA3;font-size:13px;margin-top:8px">${esc(ev.notes)}</div>` : ''}
<p style="margin:14px 0 0"><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:11px 18px;text-decoration:none;font-weight:700;text-transform:uppercase">Reserve</a></p></div>`;

export function eventsEmail({ events, member, env = process.env, kind }) {
  const base = siteUrl(env);
  // One tap opens the game in the member portal, where Reserve is a single button. No confirmation page.
  const link = ev => `${base}/games#g-${ev.id}`;
  const first = (member.full_name || 'Athlete').split(' ')[0];
  const single = events.length === 1;
  const subject = single
    ? `${kind === 'realtime' ? 'New pickup' : 'Upcoming pickup'}: ${events[0].sport}, ${formatWhen(events[0].starts_at)}`
    : `Upcoming pickups (${events.length})`;
  const intro = single && kind === 'realtime' ? 'A new pickup event was just scheduled.' : 'Here is what is coming up.';
  const prefs = `${base}/portal`;
  const unsub = `${base}/api/events?action=unsubscribe&m=${encodeURIComponent(member.id)}&t=${unsubToken(env, member.id)}`;
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:560px;margin:auto;background:#111114;border:1px solid #232329;padding:24px">
<div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div>
<h2 style="margin:12px 0 4px;text-transform:uppercase">${esc(first)}, ${esc(intro)}</h2>
${events.map(ev => card(ev, link(ev))).join('')}
<p style="color:#9A9AA3;font-size:12px;line-height:1.5">Members only. Please don't share times or locations. <a href="${esc(prefs)}" style="color:#D9A441">Change how often we email you</a> or <a href="${esc(unsub)}" style="color:#D9A441">turn off game emails</a>.</p></div></div>`;
  const text = [`${first}, ${intro}`, '', ...events.flatMap(ev => [`${ev.sport} | ${formatWhen(ev.starts_at)}`, `${ev.location_name} ${mapsLink(ev.lat, ev.lng)}`, ev.captain ? `Captain: ${ev.captain}` : '', ev.notes || '', `Reserve: ${link(ev)}`, '']), `Change how often we email you: ${prefs}`, `Turn off game emails: ${unsub}`].join('\n');
  return { subject, html, text };
}

export const sendEventsEmail = (args, env, f) =>
  sendMail({ to: args.member.email, ...eventsEmail({ ...args, env }), labels: ['events', args.kind] }, env, f);

export function cancelEmail({ ev, first }) {
  const subject = `Cancelled: ${ev.sport}, ${formatWhen(ev.starts_at)}`;
  const text = `${first}, the ${ev.sport} pickup on ${formatWhen(ev.starts_at)} at ${ev.location_name} was cancelled by the Captain.`;
  return { subject, text, html: `<p style="font-family:Arial,sans-serif">${esc(text)}</p>` };
}

export function ownerReviewEmail({ ev, captainName, link }) {
  const text = [`New pickup event awaiting your approval`, '', `Captain: ${captainName}`, `Sport: ${ev.sport}`, `When: ${formatWhen(ev.startsAt)}`, `Where: ${ev.locationName} ${mapsLink(ev.lat, ev.lng)}`, ev.notes ? `Notes: ${ev.notes}` : '', '', `Review: ${link}`].filter(Boolean).join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px"><h2>Pickup event awaiting approval</h2><p><b>Captain:</b> ${esc(captainName)}<br><b>Sport:</b> ${esc(ev.sport)}<br><b>When:</b> ${esc(formatWhen(ev.startsAt))}<br><b>Where:</b> ${esc(ev.locationName)} (<a href="${esc(mapsLink(ev.lat, ev.lng))}">map</a>)${ev.notes ? `<br><b>Notes:</b> ${esc(ev.notes)}` : ''}</p><p><a href="${esc(link)}" style="background:#D9A441;padding:10px 16px;text-decoration:none;color:#000;font-weight:700">Review &amp; approve</a></p></div>`;
  return { subject: `Approve pickup: ${ev.sport}, ${formatWhen(ev.startsAt)}`, text, html };
}

// Sent to the Captain when the owner approves or rejects a request. `link` opens the request in their portal.
export function decisionEmail({ ev, first, decision, comment, link }) {
  const approved = decision === 'approve';
  const when = formatWhen(ev.starts_at);
  const subject = approved ? `Approved: ${ev.sport}, ${when}` : `Not approved yet: ${ev.sport}, ${when}`;
  const lead = approved
    ? `${first}, your ${ev.sport} pickup on ${when} at ${ev.location_name} was approved and members are being notified.`
    : `${first}, your ${ev.sport} pickup on ${when} at ${ev.location_name} was not approved.`;
  const label = approved ? 'Note from the club' : 'Reason and what to change';
  const ask = approved ? '' : 'You can fix the issue and submit it again from your portal.';
  const text = [lead, comment ? `${label}: ${comment}` : '', ask, `View your request: ${link}`].filter(Boolean).join('\n\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5"><p>${esc(lead)}</p>
${comment ? `<p style="border-left:3px solid #D9A441;padding:6px 12px;background:#f6f6f6"><b>${esc(label)}</b><br>${esc(comment).replace(/\n/g, '<br>')}</p>` : ''}
${ask ? `<p>${esc(ask)}</p>` : ''}<p><a href="${esc(link)}" style="background:#D9A441;padding:10px 16px;text-decoration:none;color:#000;font-weight:700">View your request</a></p></div>`;
  return { subject, text, html };
}
