// Emails to the Captain who hosts a pickup: who RSVP'd, plus a 15-minute-before roster reminder.
// Every email carries a one-tap login link that opens that event (and its roster) in the host's portal.
import { formatWhen, mapsLink, shortName } from './events-core.mjs';
import { issueToken } from './captain-accounts.mjs';
import { sendMail, siteUrl } from './mailer.mjs';

export const HOST_LINK_MINUTES = 12 * 60; // single-use login link, good for the day of the event
export const REMINDER_LEAD_MINUTES = 15;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const hostSql = (sql, eventId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.capacity, e.sub_spots, e.status,
         a.id AS account_id, m.id AS host_member_id, m.full_name AS host_name, m.email AS host_email
  FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups m ON m.id = a.roster_signup_id
  WHERE e.id = ${eventId}`;

async function rosterRows(sql, eventId) {
  const rows = await sql`SELECT s.full_name, r.role FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid'
    WHERE r.event_id = ${eventId} ORDER BY r.created_at, s.id`;
  const pick = role => rows.filter(r => r.role === role).map(r => shortName(r.full_name));
  return { players: pick('player'), subs: pick('sub'), waitlist: pick('wait') };
}

async function loginLink(sql, ev, env) {
  const token = await issueToken(sql, ev.account_id, 'magic_login', HOST_LINK_MINUTES);
  return `${siteUrl(env)}/portal?token=${token}&mode=magic#ev-${ev.id}`;
}

// Pure: builds the email. `change` is { name, going } for an RSVP change, null for a reminder or a manual send.
export function hostRosterEmail({ ev, roster, link, kind, change = null }) {
  const first = String(ev.host_name || 'Captain').split(' ')[0];
  const when = formatWhen(ev.starts_at);
  const n = roster.players.length;
  const spots = ev.capacity ? `${n} of ${ev.capacity} spots` : `${n} in`;
  let subject, headline;
  if (kind === 'change') {
    subject = `${change.name} is ${change.going ? 'in' : 'out'}: ${ev.sport}, ${when} (${spots})`;
    headline = `${change.name} is ${change.going ? 'IN' : 'OUT'}`;
  } else if (kind === 'reminder') {
    subject = `Starts in ${REMINDER_LEAD_MINUTES} minutes: ${ev.sport} (${spots})`;
    headline = `Starts in ${REMINDER_LEAD_MINUTES} minutes`;
  } else {
    subject = `Your roster: ${ev.sport}, ${when} (${spots})`;
    headline = 'Your roster';
  }
  const lead = kind === 'change'
    ? `Here is who has opted in for your ${ev.sport} on ${when} right now.`
    : `Your upcoming event is ${ev.sport} on ${when} at ${ev.location_name}. Here is who has RSVP'd.`;
  const list = (title, names) => names.length ? `${title} (${names.length})\n${names.map(x => `  - ${x}`).join('\n')}` : '';
  const sections = [list('IN', roster.players) || 'IN (0)\n  Nobody yet.', list('SUBS', roster.subs), list('WAITLIST', roster.waitlist)].filter(Boolean);
  const text = [`${first},`, '', headline, lead, '', ...sections.flatMap(x => [x, '']), `Open the event and roster in your portal (logs you in): ${link}`, '', `Map: ${mapsLink(ev.lat, ev.lng)}`].join('\n');
  const block = (title, names, color) => names.length ? `<div style="margin:14px 0 4px;color:${color};letter-spacing:2px;font-size:12px;text-transform:uppercase">${esc(title)} (${names.length})</div>
<div style="font-size:15px;line-height:1.7;color:#F4F4F6">${names.map(x => esc(x)).join('<br>')}</div>` : '';
  const html = `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:560px;margin:auto;background:#111114;border:1px solid #232329;padding:24px">
<div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div>
<h2 style="margin:12px 0 4px;text-transform:uppercase">${esc(headline)}</h2>
<p style="margin:0 0 6px;color:#C9C9D1;font-size:14px;line-height:1.5">${esc(first)}, ${esc(lead)}</p>
<p style="margin:0;color:#9A9AA3;font-size:13px">${esc(ev.location_name)} &middot; <a href="${esc(mapsLink(ev.lat, ev.lng))}" style="color:#D9A441">Open map</a></p>
${block('In', roster.players, '#D9A441') || '<div style="margin:14px 0;color:#9A9AA3;font-size:14px">Nobody has opted in yet.</div>'}${block('Subs', roster.subs, '#9A9AA3')}${block('Waitlist', roster.waitlist, '#9A9AA3')}
<p style="margin:22px 0 0"><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 20px;text-decoration:none;font-weight:700;text-transform:uppercase">Open event and roster</a></p>
<p style="color:#9A9AA3;font-size:12px;line-height:1.5;margin:14px 0 0">The button logs you in and opens this event. The link works once and expires in 12 hours.</p></div></div>`;
  return { subject, text, html };
}

async function send(sql, ev, kind, change, env, fetchImpl) {
  const roster = await rosterRows(sql, ev.id);
  const link = await loginLink(sql, ev, env);
  const mail = hostRosterEmail({ ev, roster, link, kind, change });
  return sendMail({ to: ev.host_email, ...mail, labels: ['host-roster', kind] }, env, fetchImpl);
}

// Someone said they are in (or out). Never throws: a failed email must not break the RSVP.
export async function notifyHostRsvp(sql, eventId, memberId, going, env = process.env, fetchImpl = fetch) {
  try {
    const ev = (await hostSql(sql, eventId))[0];
    if (!ev || ev.status !== 'approved' || Number(ev.host_member_id) === Number(memberId)) return false;
    const who = (await sql`SELECT full_name FROM roster_signups WHERE id = ${memberId}`)[0];
    const r = await send(sql, ev, 'change', { name: shortName(who?.full_name) || 'A member', going }, env, fetchImpl);
    return Boolean(r.sent);
  } catch { console.error('Host RSVP email failed'); return false; }
}

// Run every few minutes by an external pinger (Vercel Hobby crons are daily only) and by the daily cron as a backstop.
// Claim-then-send, so overlapping runs cannot double-send. A failed send releases the claim for the next run.
export async function runHostReminders(sql, env = process.env, fetchImpl = fetch) {
  const due = await sql`SELECT e.id FROM events e
    WHERE e.status = 'approved' AND e.starts_at <= now() + (${REMINDER_LEAD_MINUTES} || ' minutes')::interval AND e.starts_at > now() - interval '10 minutes'
      AND NOT EXISTS (SELECT 1 FROM event_host_reminders h WHERE h.event_id = e.id)`;
  let sent = 0;
  for (const d of due) {
    const claimed = await sql`INSERT INTO event_host_reminders (event_id) VALUES (${d.id}) ON CONFLICT DO NOTHING RETURNING event_id`;
    if (!claimed[0]) continue;
    let ok = false;
    try {
      const ev = (await hostSql(sql, d.id))[0];
      ok = ev ? Boolean((await send(sql, ev, 'reminder', null, env, fetchImpl)).sent) : false;
    } catch { console.error('Host reminder failed'); }
    if (ok) sent++; else await sql`DELETE FROM event_host_reminders WHERE event_id = ${d.id}`;
  }
  return sent;
}

// The host taps "Email me this roster" on one of their own events.
export async function sendHostRosterNow(sql, accountId, eventId, env = process.env, fetchImpl = fetch) {
  const ev = (await hostSql(sql, eventId))[0];
  if (!ev || String(ev.account_id) !== String(accountId) || ev.status !== 'approved') return false;
  return Boolean((await send(sql, ev, 'manual', null, env, fetchImpl)).sent);
}
