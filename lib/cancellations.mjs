// Cancellation records: why members leave, plus one owner alert and one member confirmation per cancellation.
// One OPEN row per member (resumed_at IS NULL). Whoever inserts it first owns the notifications, so the portal
// and the Stripe webhook never double-send.
import { ownerRecipients, sendOwnerMessage } from './owner-alert.mjs';
import { sendCancelConfirm } from './account-emails.mjs';
import { siteUrl } from './mailer.mjs';

export const REASONS = {
  too_expensive: 'Too expensive',
  not_enough_time: 'Not enough time',
  schedule: "Meetup times don't work for me",
  too_far: 'Too far away',
  not_enough_players: 'Not enough people or games near me',
  skill_level: "Skill level wasn't a fit",
  injury: 'Injury or health',
  moving: 'Moving away',
  found_other: 'Found another club or league',
  not_expected: "Wasn't what I expected",
  other: 'Other',
  no_answer: 'Prefer not to say',
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function cleanReason(reason, comment) {
  const r = Object.prototype.hasOwnProperty.call(REASONS, reason) ? reason : null;
  const c = String(comment ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  return { reason: r, comment: c || null };
}

// Returns the new row id, or null when an open cancellation already exists (then only fills in a reason if given).
export async function openCancellation(sql, { memberId, source, accessEnds, reason, comment }) {
  const c = cleanReason(reason, comment);
  const rows = await sql`INSERT INTO membership_cancellations (member_id, source, access_ends, reason, comment)
    VALUES (${memberId}, ${source}, ${accessEnds || null}::timestamptz, ${c.reason}, ${c.comment})
    ON CONFLICT (member_id) WHERE resumed_at IS NULL DO NOTHING RETURNING id`;
  if (rows[0]) return rows[0].id;
  if (c.reason) await sql`UPDATE membership_cancellations SET reason = ${c.reason}, comment = ${c.comment}
    WHERE member_id = ${memberId} AND resumed_at IS NULL AND reason IS NULL`;
  return null;
}
export const dropCancellation = (sql, id) => sql`DELETE FROM membership_cancellations WHERE id = ${id}`;
export const markResumed = (sql, memberId) => sql`UPDATE membership_cancellations SET resumed_at = now() WHERE member_id = ${memberId} AND resumed_at IS NULL`;
// Resume seen in Stripe: close the open row only if the Stripe event is newer than the row, so a late
// pre-cancel event cannot reopen the gate.
export const markResumedByEvent = (sql, memberId, eventCreatedSec) => sql`UPDATE membership_cancellations SET resumed_at = now()
  WHERE member_id = ${memberId} AND resumed_at IS NULL AND created_at < to_timestamp(${Number(eventCreatedSec) || 0})`;

export async function reasonTally(sql) {
  const rows = await sql`SELECT COALESCE(c.reason, 'no_answer') AS reason, COUNT(*)::int AS n FROM membership_cancellations c
    JOIN roster_signups r ON r.id = c.member_id WHERE r.environment = 'production' GROUP BY 1 ORDER BY n DESC`;
  return rows.map(r => ({ reason: r.reason, label: REASONS[r.reason] || r.reason, n: r.n }));
}

export function ownerCancelEmail(m, tally = []) {
  const tag = m.environment && m.environment !== 'production' ? '[TEST] ' : '';
  const plan = `${m.billing_period === 'annual' ? 'Annual' : 'Monthly'}${m.club_captain ? ' + Club Captain' : ''}`;
  const ends = m.access_ends ? new Date(m.access_ends).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' }) : '';
  const rows = [['Name', m.full_name], ['Email', m.email], ['Plan', plan], ['Access ends', ends],
    ['Reason', m.reason ? REASONS[m.reason] : 'Not given'], ['Comment', m.comment], ['Canceled via', m.source === 'portal' ? 'Member portal' : 'Stripe (billing or dashboard)'],
    ['Environment', m.environment]].filter(([, v]) => v);
  const total = tally.reduce((a, t) => a + t.n, 0);
  const tallyLines = tally.map(t => `${t.label}: ${t.n}`);
  const text = ['Membership cancellation — Mansfield Athletic Club', '', ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(total ? ['', `Reasons so far (${total} cancellations):`, ...tallyLines] : [])].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px"><h2 style="margin:0 0 12px">${esc(tag)}Membership canceled</h2><table cellpadding="4">${rows.map(([k, v]) => `<tr><td style="color:#666">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table>${total ? `<h3 style="margin:16px 0 6px">Reasons so far (${total})</h3><ul>${tally.map(t => `<li>${esc(t.label)}: <strong>${t.n}</strong></li>`).join('')}</ul>` : ''}</div>`;
  return { subject: `${tag}Cancellation: ${m.full_name} (${plan})`, text, html };
}

// Sends the owner alert (once) for a cancellation row, and at most one per member per 24 hours so repeated
// cancel/keep cycles cannot flood the owner's inbox. Safe to call repeatedly.
export async function notifyOwnerOfCancel(sql, cancelId, env = process.env, fetchImpl = fetch) {
  if (!cancelId || !ownerRecipients(env).length) return { sent: false };
  const claim = await sql`UPDATE membership_cancellations c SET owner_notified_at = now() WHERE c.id = ${cancelId} AND c.owner_notified_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM membership_cancellations p WHERE p.member_id = c.member_id AND p.id <> c.id AND p.owner_notified_at > now() - interval '24 hours')
    RETURNING c.member_id`;
  if (!claim[0]) return { sent: false };
  try {
    const m = (await sql`SELECT r.full_name, r.email, r.billing_period, r.club_captain, r.environment, c.reason, c.comment, c.source, c.access_ends
      FROM membership_cancellations c JOIN roster_signups r ON r.id = c.member_id WHERE c.id = ${cancelId}`)[0];
    const email = ownerCancelEmail(m, await reasonTally(sql).catch(() => []));
    await sendOwnerMessage(email, env, fetchImpl, ['owner-alert', 'membership-cancel']);
    return { sent: true };
  } catch (e) {
    await sql`UPDATE membership_cancellations SET owner_notified_at = NULL WHERE id = ${cancelId}`.catch(() => {});
    throw e;
  }
}

// Stripe-originated cancellation (billing dashboard, Stripe-side change, ended subscription): record it, then send the
// member confirmation and owner alert, each claim-guarded so it goes out once. Anything that fails is left unclaimed and
// the error is thrown after both were tried, so the webhook answers 500 and Stripe redelivers (which retries only what
// is still unsent). Portal-recorded cancellations are skipped here: the portal sends its own emails.
export async function handleStripeCancel(sql, memberId, { accessEnds, removed = 0 }, env = process.env, fetchImpl = fetch) {
  const newId = await openCancellation(sql, { memberId, source: 'stripe', accessEnds });
  const open = (await sql`SELECT id, source, member_notified_at, owner_notified_at FROM membership_cancellations
    WHERE member_id = ${memberId} AND resumed_at IS NULL`)[0] || (newId ? { id: newId, source: 'stripe', member_notified_at: null, owner_notified_at: null } : null);
  if (!open) return { created: false };
  const errors = [];
  if (open.source === 'stripe' && !open.member_notified_at) {
    const claim = await sql`UPDATE membership_cancellations SET member_notified_at = now() WHERE id = ${open.id} AND member_notified_at IS NULL RETURNING id`;
    if (claim[0]) {
      try {
        const m = (await sql`SELECT full_name, email FROM roster_signups WHERE id = ${memberId}`)[0];
        if (m?.email) await sendCancelConfirm(m.email, { first: String(m.full_name || 'Athlete').split(' ')[0], accessEnds, removed, portalLink: `${siteUrl(env)}/portal` }, env, fetchImpl);
      } catch (e) {
        await sql`UPDATE membership_cancellations SET member_notified_at = NULL WHERE id = ${open.id}`.catch(() => {});
        errors.push(e);
      }
    }
  }
  if (!open.owner_notified_at) {
    try { await notifyOwnerOfCancel(sql, open.id, env, fetchImpl); } catch (e) { errors.push(e); }
  }
  if (errors.length) throw errors[0];
  return { created: !!newId };
}
