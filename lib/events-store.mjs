// Database + notification logic for pickup events. All SQL is parameterized.
import { newToken, sha256 } from './auth.mjs';
import { digestAppliesToday, formatWhen, shortName, settleRoles } from './events-core.mjs';
import { sendEventsEmail, cancelEmail, ownerReviewEmail, decisionEmail } from './event-email.mjs';
import { sendMail, siteUrl } from './mailer.mjs';
import { ownerRecipients } from './owner-alert.mjs';

export const MAX_PENDING_EVENTS = 5;   // awaiting owner review, per Captain
export const MAX_EVENTS_PER_DAY = 10;  // created in any rolling 24h, per Captain
const EVENT_CREATE_LOCK = 7340001;
export const MAX_PENDING_TOTAL = 30;   // awaiting review across all Captains (caps owner review emails)

// Returns null when the Captain is over a limit, so one account cannot flood the owner's review inbox.
export async function createEvent(sql, accountId, v, autoApprove) {
  const reviewToken = newToken();
  const insert = sql`INSERT INTO events (created_by_account_id, sport, starts_at, location_name, lat, lng, notes, capacity, sub_spots, status, review_token_hash, approved_at)
    SELECT ${accountId}, ${v.sport}, ${v.startsAt}, ${v.locationName}, ${v.lat}, ${v.lng}, ${v.notes}, ${v.capacity ?? null}, ${v.subSpots ?? null},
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
  const rows = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.status, e.owner_comment, r.full_name AS captain
    FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups r ON r.id = a.roster_signup_id
    WHERE e.review_token_hash = ${sha256(token)}`;
  return rows[0] || null;
}

export async function decide(sql, token, decision, comment = '') {
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const rows = await sql`UPDATE events SET status = ${status}, owner_comment = ${comment || null}, decided_at = now(),
      approved_at = CASE WHEN ${status} = 'approved' THEN now() ELSE approved_at END
    WHERE review_token_hash = ${sha256(token)} AND status = 'pending' RETURNING id`;
  return rows[0]?.id ?? null;
}

// Emails the Captain the owner's decision and comment, with a link to the request in their portal.
export async function notifyDecision(sql, eventId, decision, comment, env = process.env) {
  const rows = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, m.full_name, m.email
    FROM events e JOIN captain_accounts a ON a.id = e.created_by_account_id JOIN roster_signups m ON m.id = a.roster_signup_id
    WHERE e.id = ${eventId}`;
  const r = rows[0];
  if (!r) return false;
  const link = `${siteUrl(env)}/portal#ev-${r.id}`;
  try {
    await sendMail({ to: r.email, ...decisionEmail({ ev: r, first: (r.full_name || 'Captain').split(' ')[0], decision, comment, link }), labels: ['event-decision'] }, env);
    return true;
  } catch { console.error('Decision email failed'); return false; }
}

const upcomingMemberSql = (sql, eventId) => sql`
  SELECT m.id AS member_id, m.full_name, m.email, m.notify_pref,
         e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes,
         (SELECT cr.full_name FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_full_name
  FROM roster_signups m CROSS JOIN events e
  WHERE m.payment_status = 'paid' AND m.qualified = true
    AND e.status = 'approved'
    AND ((e.id = ${eventId}::bigint AND e.starts_at > now() - interval '3 hours')
      OR (${eventId}::bigint IS NULL AND e.starts_at > now() AND e.starts_at < now() + interval '14 days'))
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
    map.get(r.member_id).events.push({ id: r.id, sport: r.sport, starts_at: r.starts_at, location_name: r.location_name, lat: r.lat, lng: r.lng, notes: r.notes, captain: shortName(r.captain_full_name) });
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
  SELECT e.sport, (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS going
  FROM events e
  WHERE e.status = 'approved' AND e.starts_at > now() - interval '3 hours'
  ORDER BY e.starts_at`;

// Raw rows include full names; pass them through presentMemberEvent before they leave the server.
export const memberEvents = (sql, memberId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.capacity, e.sub_spots,
    (SELECT json_build_object('n', cr.full_name, 's', CASE WHEN cr.avatar IS NOT NULL THEN cr.public_slug END, 'b', cr.badge_verified_at IS NOT NULL) FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_info,
    NOT EXISTS (SELECT 1 FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id AND cr.captain_active IS TRUE) AS needs_captain,
    (SELECT cr.full_name FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_full_name,
    (SELECT coalesce(array_agg(s.full_name ORDER BY r.created_at), '{}') FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS attendee_names,
    (SELECT coalesce(json_agg(json_build_object('n', s.full_name, 's', CASE WHEN s.avatar IS NOT NULL THEN s.public_slug END, 'c', coalesce(s.captain_active, false), 'b', s.badge_verified_at IS NOT NULL, 'r', r.role) ORDER BY r.created_at), '[]'::json) FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id) AS attendee_info,
    (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS going,
    EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS me,
    (SELECT r.role FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS my_role
  FROM events e WHERE e.status = 'approved' AND e.starts_at > now() - interval '3 hours' ORDER BY e.starts_at`;

export const myEvents = (sql, accountId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.capacity, e.sub_spots, e.status, e.owner_comment,
    (SELECT round(avg(x.stars)::numeric, 1)::float FROM event_ratings x WHERE x.event_id = e.id AND x.stars IS NOT NULL) AS avg_stars,
    (SELECT count(*)::int FROM event_ratings x WHERE x.event_id = e.id AND x.stars IS NOT NULL) AS rating_count,
    (SELECT count(*)::int FROM event_ratings x WHERE x.event_id = e.id AND x.again) AS again_count,
    (SELECT count(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.checked_in_at IS NOT NULL) AS attended,
    (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS going
  FROM events e WHERE e.created_by_account_id = ${accountId} AND e.starts_at > now() - interval '30 days' AND e.status <> 'cancelled'
  ORDER BY e.starts_at`;

// Removes a member from sessions that start on/after `fromIso` (or all future ones when null). Returns how many.
export async function removeFutureRsvps(sql, memberId, fromIso = null) {
  const rows = await sql`DELETE FROM event_rsvps r USING events e
    WHERE e.id = r.event_id AND r.roster_signup_id = ${memberId} AND e.starts_at > now()
      AND (${fromIso}::timestamptz IS NULL OR e.starts_at >= ${fromIso}::timestamptz)
    RETURNING r.event_id`;
  for (const id of new Set(rows.map(r => r.event_id))) await settleEvent(sql, id);
  return rows.length;
}

// Access has ended (subscription canceled/unpaid): drop every future RSVP and cancel any future games they host
// (attendees are emailed). Safe to run more than once.
export async function releaseMemberFromFuture(sql, memberId, env = process.env) {
  await removeFutureRsvps(sql, memberId, null);
  const hosted = await sql`UPDATE events SET status = 'cancelled'
    WHERE created_by_account_id IN (SELECT id FROM captain_accounts WHERE roster_signup_id = ${memberId})
      AND status IN ('pending', 'approved') AND starts_at > now() RETURNING id`;
  for (const e of hosted) await notifyCancelled(sql, e.id, env).catch(() => {});
  return hosted.length;
}

// Giving up Captain: cancel the games they host (attendees are emailed). Their own RSVPs to other games stay.
export async function cancelHostedGames(sql, memberId, env = process.env) {
  const hosted = await sql`UPDATE events SET status = 'cancelled'
    WHERE created_by_account_id IN (SELECT id FROM captain_accounts WHERE roster_signup_id = ${memberId})
      AND status IN ('pending', 'approved') AND starts_at > now() RETURNING id`;
  for (const e of hosted) await notifyCancelled(sql, e.id, env).catch(() => {});
  return hosted.length;
}

// Roster for one of this Captain's events: first name + last initial only, with check-in state.
export async function captainRoster(sql, accountId, eventId) {
  const own = await sql`SELECT 1 FROM events WHERE id = ${eventId} AND created_by_account_id = ${accountId} AND status = 'approved'`;
  if (!own[0]) return null;
  const rows = await sql`SELECT s.id AS member_id, s.full_name, r.checked_in_at, CASE WHEN s.avatar IS NOT NULL THEN s.public_slug END AS slug, coalesce(s.captain_active, false) AS captain, s.badge_verified_at IS NOT NULL AS badass, r.role
    FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid'
    WHERE r.event_id = ${eventId} ORDER BY lower(s.full_name), s.id`;
  return rows.map(r => ({ memberId: r.member_id, name: shortName(r.full_name), checkedIn: Boolean(r.checked_in_at), slug: r.slug || null, captain: Boolean(r.captain), badass: Boolean(r.badass), role: r.role }));
}

// Games that already happened (last 60 days), newest first. Every member can open any of them to read the chat; `joined` marks the
// ones they held a spot on or hosted, which are the ones they can rate.
export const pastForMember = (sql, memberId, accountId) => sql`
  SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.capacity, e.sub_spots, (e.created_by_account_id = ${accountId ?? null}::bigint) AS hosted,
    EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS joined,
    (SELECT cr.full_name FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_full_name,
    (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS going,
    (SELECT count(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.checked_in_at IS NOT NULL) AS attended,
    (SELECT x.stars FROM event_ratings x WHERE x.event_id = e.id AND x.member_id = ${memberId}) AS my_stars,
    (SELECT x.again FROM event_ratings x WHERE x.event_id = e.id AND x.member_id = ${memberId}) AS my_again,
    (SELECT round(avg(x.stars)::numeric, 1)::float FROM event_ratings x WHERE x.event_id = e.id AND x.stars IS NOT NULL) AS avg_stars,
    (SELECT count(*)::int FROM event_ratings x WHERE x.event_id = e.id AND x.stars IS NOT NULL) AS rating_count,
    (SELECT count(*)::int FROM event_ratings x WHERE x.event_id = e.id AND x.again) AS again_count
  FROM events e
  WHERE e.status = 'approved' AND e.starts_at <= now() AND e.starts_at > now() - interval '60 days'
  ORDER BY e.starts_at DESC LIMIT 40`;

// Hosting a game counts as that day's workout, and so does being checked in at one.
export const creditHostWorkouts = (sql, memberId, accountId) => sql`
  INSERT INTO member_workouts (member_id, day)
  SELECT ${memberId}, (e.starts_at AT TIME ZONE 'America/Chicago')::date FROM events e
  WHERE e.created_by_account_id = ${accountId} AND e.status = 'approved' AND e.starts_at <= now() - interval '90 minutes' AND e.starts_at > now() - interval '60 days'
  ON CONFLICT DO NOTHING`;

// An attendee rates a game they RSVP'd to (1 to 5 stars) and/or asks to do it again. Either can be sent alone.
export async function rateEvent(sql, memberId, accountId, eventId, { stars, again }) {
  const ok = await sql`SELECT 1 FROM events e WHERE e.id = ${eventId} AND e.status = 'approved' AND e.starts_at <= now()
    AND e.created_by_account_id IS DISTINCT FROM ${accountId ?? null}::bigint
    AND EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId})`;
  if (!ok[0]) return false;
  const st = stars ?? null, ag = again ?? null;
  await sql`INSERT INTO event_ratings (event_id, member_id, stars, again) VALUES (${eventId}, ${memberId}, ${st}, ${ag ?? false})
    ON CONFLICT (event_id, member_id) DO UPDATE SET stars = coalesce(${st}::smallint, event_ratings.stars),
      again = CASE WHEN ${ag}::boolean IS NULL THEN event_ratings.again ELSE ${ag}::boolean END`;
  return true;
}

export async function setCheckin(sql, accountId, eventId, memberId, checked) {
  const rows = await sql`UPDATE event_rsvps r SET checked_in_at = CASE WHEN ${checked}::boolean THEN coalesce(r.checked_in_at, now()) ELSE NULL END
    FROM events e WHERE e.id = r.event_id AND e.created_by_account_id = ${accountId} AND e.status = 'approved'
      AND r.event_id = ${eventId} AND r.roster_signup_id = ${memberId} RETURNING r.roster_signup_id`;
  if (rows[0] && checked) await sql`INSERT INTO member_workouts (member_id, day) SELECT ${memberId}, (starts_at AT TIME ZONE 'America/Chicago')::date FROM events WHERE id = ${eventId} ON CONFLICT DO NOTHING`;
  return Boolean(rows[0]);
}

export { formatWhen };

// Puts everyone in the right spot for an event: players first (up to the spot limit), then subs (up to sub_spots), then
// the waitlist, each in sign-up order. Existing players keep their place ahead of subs, and subs ahead of the waitlist.
export async function settleEvent(sql, eventId) {
  const ev = (await sql`SELECT capacity, sub_spots FROM events WHERE id = ${eventId}`)[0];
  if (!ev) return;
  const rows = await sql`SELECT roster_signup_id AS id, role FROM event_rsvps WHERE event_id = ${eventId}`;
  const targets = settleRoles(rows, ev.capacity, ev.sub_spots);
  for (const [id, role] of targets) await sql`UPDATE event_rsvps SET role = ${role} WHERE event_id = ${eventId} AND roster_signup_id = ${id}`;
}
