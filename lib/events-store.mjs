// Database + notification logic for pickup events. All SQL is parameterized.
import { newToken, sha256 } from './auth.mjs';
import { digestAppliesToday, formatWhen } from './events-core.mjs';
import { sendEventsEmail, cancelEmail, ownerReviewEmail } from './event-email.mjs';
import { sendMail, siteUrl } from './mailer.mjs';
import { ownerRecipients } from './owner-alert.mjs';

export const MAX_PENDING_EVENTS = 5;   // awaiting owner review, per Captain
export const MAX_EVENTS_PER_DAY = 10;  // created in any rolling 24h, per Captain
const EVENT_CREATE_LOCK = 7340001;
export const MAX_PENDING_TOTAL = 30;   // awaiting review across all Captains (caps owner review emails)

// Returns null when the Captain is over a limit, so one account cannot flood the owner's review inbox.
export async function createEvent(sql, accountId, v, autoApprove) {
  const reviewToken = newToken();
  const insert = sql`INSERT INTO events (created_by_account_id, sport, starts_at, location_name, lat, lng, notes, status, review_token_hash, approved_at)
    SELECT ${accountId}, ${v.sport}, ${v.startsAt}, ${v.locationName}, ${v.lat}, ${v.lng}, ${v.notes},
      ${autoApprove ? 'approved' : 'pending'}, ${sha256(reviewToken)}, ${autoApprove ? new Date().toISOString() : null}
    WHERE (SELECT count(*) FROM events WHERE created_by_account_id = ${accountId} AND status = 'pending') < ${MAX_PENDING_EVENTS}
      AND (SELECT count(*) FROM events WHERE created_by_account_id = ${accountId} AND created_at > now() - interval '24 hours') < ${MAX_EVENTS_PER_DAY}
      AND (SELECT count(*) FROM events WHERE status = 'pending') < ${MAX_PENDING_TOTAL}
      AND NOT EXISTS (SELECT 1 FROM events WHERE created_by_account_id = ${accountId} AND status IN ('pending', 'approved')
        AND sport = ${v.sport} AND starts_at = ${v.startsAt} AND location_name = ${v.locationName})
    RETURNING id, status`;
  // Serialize creators with a transaction-scoped advisory lock so concurrent requests cannot all pass the
  // count checks before any of them inserts (READ COMMITTED would otherwise let a burst exceed the caps).
  let rows;
  if (typeof sql.transaction === 'function') {
    const res = await sql.transaction([sql`SELECT pg_advisory_xact_lock(${EVENT_CREATE_LOCK})`, insert]);
    rows = res[1];
  } else rows = await insert;
  if (!rows[0]) return null;
  return { id: rows[0].id, status: rows[0].status, reviewToken };
}

export async function emailOwnerForReview(v, captainName, reviewToken, env = process.env) {
  const link = `${siteUrl(env)}/review?token=${reviewToken}`;
  const mail = ownerReviewEmail({ ev: v, captainName, link });
  for (const to of ownerRecipients(env)) {
    try { await sendMail({ to, ...mail, labels: ['owner-event-review'] }, { ...env, WELCOME_EMAIL_ALLOWLIST: '' }); }
    catch { console.error('Owner review email failed'); }
  }
}

export async function reviewLookup(sql, token) {
  const rows = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.status, r.full_name AS captain
    FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE e.review_token_hash = ${sha256(token)}`;
  return rows[0] || null;
}

export async function decide(sql, token, decision) {
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const rows = await sql`UPDATE events SET status = ${status}, approved_at = CASE WHEN ${status} = 'approved' THEN now() ELSE approved_at END
    WHERE review_token_hash = ${sha256(token)} AND status = 'pending' RETURNING id`;
  return rows[0]?.id ?? null;
}

const upcomingMemberSql = (sql, eventId) => sql`
  SELECT m.id AS member_id, m.full_name, m.email, m.notify_pref,
         e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes
  FROM roster_signups m CROSS JOIN events e
  WHERE m.payment_status = 'paid' AND m.qualified = true
    AND e.status = 'approved' AND e.starts_at > now()
    AND (e.id = ${eventId}::bigint OR (${eventId}::bigint IS NULL AND e.starts_at < now() + interval '14 days'))
    AND NOT EXISTS (SELECT 1 FROM event_notifications n WHERE n.event_id = e.id AND n.roster_signup_id = m.id)
  ORDER BY m.id, e.starts_at`;

// Claim (insert) before sending so overlapping runs can't double-send; release on failure so the
// daily run retries. Concurrency is bounded to stay inside serverless time limits.
async function deliver(sql, env, groups, kind) {
  let sent = 0;
  const queue = [...groups];
  async function worker() {
    for (let g = queue.shift(); g; g = queue.shift()) {
      const ids = g.events.map(e => e.id);
      const claimed = await sql`INSERT INTO event_notifications (event_id, roster_signup_id)
        SELECT unnest(${ids}::bigint[]), ${g.member.id} ON CONFLICT DO NOTHING RETURNING event_id`;
      const mine = g.events.filter(e => claimed.some(c => String(c.event_id) === String(e.id)));
      if (!mine.length) continue;
      try {
        const r = await sendEventsEmail({ events: mine, member: g.member, kind }, env);
        if (r.sent) { sent++; continue; }
        if (r.skipped) { sent += 0; }
      } catch { console.error('Event email failed'); }
      await sql`DELETE FROM event_notifications WHERE roster_signup_id = ${g.member.id} AND event_id = ANY(${mine.map(e => e.id)}::bigint[])`;
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker));
  return sent;
}

function group(rows, keep) {
  const map = new Map();
  for (const r of rows) {
    if (!keep(r)) continue;
    if (!map.has(r.member_id)) map.set(r.member_id, { member: { id: r.member_id, full_name: r.full_name, email: r.email }, events: [] });
    map.get(r.member_id).events.push({ id: r.id, sport: r.sport, starts_at: r.starts_at, location_name: r.location_name, lat: r.lat, lng: r.lng, notes: r.notes });
  }
  return [...map.values()];
}

// Called when an event is approved: members on "real time" get it immediately.
export async function notifyRealtime(sql, eventId, env = process.env) {
  const rows = await upcomingMemberSql(sql, eventId);
  return deliver(sql, env, group(rows, r => r.notify_pref === 'realtime'), 'realtime');
}

// Daily cron: daily + weekly (Mondays) digests, and catch-up for real-time sends that failed.
export async function runDigests(sql, env = process.env, now = new Date()) {
  const rows = await upcomingMemberSql(sql, null);
  const groups = group(rows, r => digestAppliesToday(r.notify_pref, now));
  return deliver(sql, env, groups, 'digest');
}

export async function notifyCancelled(sql, eventId, env = process.env) {
  const rows = await sql`SELECT e.sport, e.starts_at, e.location_name, m.full_name, m.email FROM event_rsvps r
    JOIN events e ON e.id = r.event_id JOIN roster_signups m ON m.id = r.roster_signup_id WHERE e.id = ${eventId}`;
  for (const r of rows) {
    try { await sendMail({ to: r.email, ...cancelEmail({ ev: r, first: (r.full_name || 'Athlete').split(' ')[0] }), labels: ['event-cancelled'] }, env); }
    catch { console.error('Cancel email failed'); }
  }
}

export const publicSummary = sql => sql`
  SELECT e.sport, (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id) AS going
  FROM events e
  WHERE e.status = 'approved' AND e.starts_at > now()
  ORDER BY e.starts_at`;

export const memberEvents = (sql, memberId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes,
    (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id) AS going,
    EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS me
  FROM events e WHERE e.status = 'approved' AND e.starts_at > now() ORDER BY e.starts_at`;

export const myEvents = (sql, accountId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.status,
    (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id) AS going
  FROM events e WHERE e.created_by_account_id = ${accountId} AND e.starts_at > now() - interval '1 day' AND e.status <> 'cancelled'
  ORDER BY e.starts_at`;

export { formatWhen };
