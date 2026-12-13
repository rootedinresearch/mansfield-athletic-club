// Database layer for the game group chat. All SQL is parameterized.
import { RATE_LIMIT_PER_MINUTE, UNREAD_WINDOW_DAYS, countUnread, presentMessage, systemLine } from './chat-core.mjs';

const POST_LOCK = 7340002;
export const PAGE_SIZE = 100;

// Runs queries in one transaction when the driver supports it (Neon HTTP), else one after another (tests).
async function tx(sql, build) {
  if (typeof sql.transaction === 'function') return sql.transaction(build(sql));
  const out = []; for (const q of build(sql)) out.push(await q); return out;
}

// One approved game plus what this member holds on it (their RSVP role) and who its Captain is.
export async function loadGame(sql, eventId, memberId) {
  const rows = await sql`SELECT e.id, e.sport, e.starts_at, e.location_name, e.status, e.capacity, e.sub_spots, e.created_by_account_id,
      (SELECT ca.roster_signup_id FROM captain_accounts ca WHERE ca.id = e.created_by_account_id) AS captain_member_id,
      (SELECT r.role FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS rsvp_role,
      (SELECT r.created_at FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${memberId}) AS rsvp_at,
      (SELECT count(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.role = 'player') AS going
    FROM events e WHERE e.id = ${eventId} AND e.status = 'approved'`;
  return rows[0] || null;
}

// Newest `limit` messages (oldest first), or only messages after `since` ({ id } or { at }).
export async function listMessages(sql, eventId, { since = null, limit = PAGE_SIZE } = {}) {
  const sinceId = since?.id ?? null, sinceAt = since?.at ?? null;
  const rows = await sql`SELECT m.id, m.event_id, m.author_id, a.full_name AS author_name, m.body, m.reply_to_id, m.pinned, m.kind, m.created_at, m.deleted_at,
      rm.author_id AS reply_author_id, ra.full_name AS reply_author_name, rm.body AS reply_body
    FROM game_messages m JOIN roster_signups a ON a.id = m.author_id
    LEFT JOIN game_messages rm ON rm.id = m.reply_to_id AND rm.deleted_at IS NULL
    LEFT JOIN roster_signups ra ON ra.id = rm.author_id
    WHERE m.event_id = ${eventId} AND m.deleted_at IS NULL
      AND (${sinceId}::bigint IS NULL OR m.id > ${sinceId}::bigint)
      AND (${sinceAt}::timestamptz IS NULL OR date_trunc('milliseconds', m.created_at) > ${sinceAt}::timestamptz)
    ORDER BY m.created_at DESC, m.id DESC LIMIT ${limit}`;
  return rows.reverse();
}

export async function pinnedMessage(sql, eventId) {
  const rows = await sql`SELECT m.id, m.event_id, m.author_id, a.full_name AS author_name, m.body, m.reply_to_id, m.pinned, m.kind, m.created_at, m.deleted_at,
      NULL::bigint AS reply_author_id, NULL::text AS reply_author_name, NULL::text AS reply_body
    FROM game_messages m JOIN roster_signups a ON a.id = m.author_id
    WHERE m.event_id = ${eventId} AND m.pinned AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1`;
  return rows[0] || null;
}

export async function messageCount(sql, eventId) {
  const r = await sql`SELECT count(*)::int AS n FROM game_messages WHERE event_id = ${eventId} AND kind = 'user' AND deleted_at IS NULL`;
  return r[0]?.n ?? 0;
}

// Total user messages per game, for the Games list. System lines and deleted posts do not count.
export async function messageCounts(sql, eventIds) {
  if (!eventIds.length) return {};
  const rows = await sql`SELECT event_id, count(*)::int AS n FROM game_messages
    WHERE event_id = ANY(${eventIds}::bigint[]) AND kind = 'user' AND deleted_at IS NULL GROUP BY event_id`;
  return Object.fromEntries(rows.map(r => [String(r.event_id), r.n]));
}

// Inserts one message unless the member is over the per-minute limit. Returns the new row, or { limited: true }.
// The limit is checked in the same statement as the insert, serialized per member with an advisory lock.
export async function postMessage(sql, { eventId, memberId, body, replyToId = null }) {
  const insert = sql`INSERT INTO game_messages (event_id, author_id, body, reply_to_id, kind)
    SELECT ${eventId}, ${memberId}, ${body}, (SELECT id FROM game_messages WHERE id = ${replyToId}::bigint AND event_id = ${eventId} AND deleted_at IS NULL), 'user'
    WHERE (SELECT count(*) FROM game_messages WHERE author_id = ${memberId} AND kind = 'user' AND created_at > now() - interval '1 minute') < ${RATE_LIMIT_PER_MINUTE}
    RETURNING id`;
  const res = typeof sql.transaction === 'function'
    ? (await sql.transaction([sql`SELECT pg_advisory_xact_lock(${POST_LOCK}::int, ${Number(memberId) % 2147483647}::int)`, insert]))[1]
    : await insert;
  if (!res[0]) return { limited: true };
  const rows = await sql`SELECT m.id, m.event_id, m.author_id, a.full_name AS author_name, m.body, m.reply_to_id, m.pinned, m.kind, m.created_at, m.deleted_at,
      rm.author_id AS reply_author_id, ra.full_name AS reply_author_name, rm.body AS reply_body
    FROM game_messages m JOIN roster_signups a ON a.id = m.author_id
    LEFT JOIN game_messages rm ON rm.id = m.reply_to_id AND rm.deleted_at IS NULL LEFT JOIN roster_signups ra ON ra.id = rm.author_id
    WHERE m.id = ${res[0].id}`;
  return { row: rows[0] };
}

// "Kevin S. reserved a spot · 9 in, 1 spot left". Best effort: a failed system line never blocks a reservation.
export async function addSystemMessage(sql, { eventId, memberId, action, role }) {
  try {
    const g = (await sql`SELECT e.capacity, (SELECT count(*)::int FROM event_rsvps r WHERE r.event_id = e.id AND r.role = 'player') AS going,
        (SELECT full_name FROM roster_signups WHERE id = ${memberId}) AS name FROM events e WHERE e.id = ${eventId}`)[0];
    if (!g) return false;
    const body = systemLine({ name: g.name, action, going: g.going, capacity: g.capacity, role });
    await sql`INSERT INTO game_messages (event_id, author_id, body, kind) VALUES (${eventId}, ${memberId}, ${body}, 'system')`;
    return true;
  } catch { console.error('Chat system line failed'); return false; }
}

export async function markRead(sql, eventId, memberId) {
  await sql`INSERT INTO game_chat_reads (event_id, member_id, last_read_at) VALUES (${eventId}, ${memberId}, now())
    ON CONFLICT (event_id, member_id) DO UPDATE SET last_read_at = now()`;
}

export async function lastReadAt(sql, eventId, memberId) {
  const r = await sql`SELECT last_read_at FROM game_chat_reads WHERE event_id = ${eventId} AND member_id = ${memberId}`;
  return r[0]?.last_read_at ?? null;
}

export async function getPrefs(sql, eventId, memberId) {
  const r = await sql`SELECT mode FROM game_chat_prefs WHERE event_id = ${eventId} AND member_id = ${memberId}`;
  return { mode: r[0]?.mode || 'all' };
}
export async function setPrefs(sql, eventId, memberId, mode) {
  await sql`INSERT INTO game_chat_prefs (event_id, member_id, mode) VALUES (${eventId}, ${memberId}, ${mode})
    ON CONFLICT (event_id, member_id) DO UPDATE SET mode = ${mode}`;
  return { mode };
}

// { total, perGame } for the signed-in member. Candidate rows come from one query (games I hold a spot on, last week, not muted,
// not mine, not deleted, newer than my last read); countUnread applies the mentions rule and re-checks every filter.
export async function unreadSummary(sql, me) {
  const rows = await sql`SELECT m.event_id, m.id, m.author_id, m.body, m.kind, m.created_at, m.deleted_at, ra.author_id AS reply_author_id,
      coalesce(p.mode, 'all') AS mode, greatest(coalesce(cr.last_read_at, r.created_at), r.created_at) AS last_read_at
    FROM event_rsvps r
    JOIN events e ON e.id = r.event_id AND e.status = 'approved' AND e.starts_at > now() - (${UNREAD_WINDOW_DAYS} || ' days')::interval
    LEFT JOIN game_chat_prefs p ON p.event_id = r.event_id AND p.member_id = r.roster_signup_id
    LEFT JOIN game_chat_reads cr ON cr.event_id = r.event_id AND cr.member_id = r.roster_signup_id
    JOIN game_messages m ON m.event_id = r.event_id AND m.deleted_at IS NULL AND m.kind = 'user' AND m.author_id <> ${me.member_id}
      AND m.created_at > greatest(coalesce(cr.last_read_at, r.created_at), r.created_at)
    LEFT JOIN game_messages ra ON ra.id = m.reply_to_id
    WHERE r.roster_signup_id = ${me.member_id} AND coalesce(p.mode, 'all') <> 'mute'
    ORDER BY m.id DESC LIMIT 2000`;
  const games = {};
  for (const r of rows) games[r.event_id] = { reserved: true, mode: r.mode, lastReadAt: r.last_read_at };
  return countUnread({ rows, games, me });
}

// The game a message belongs to (for moderation checks).
export async function messageEvent(sql, messageId) {
  const r = await sql`SELECT m.id, m.event_id, m.pinned, m.deleted_at, e.created_by_account_id, e.starts_at, e.status
    FROM game_messages m JOIN events e ON e.id = m.event_id WHERE m.id = ${messageId}`;
  return r[0] || null;
}

export async function deleteMessage(sql, messageId) {
  const r = await sql`UPDATE game_messages SET deleted_at = now(), pinned = false WHERE id = ${messageId} AND deleted_at IS NULL AND kind = 'user' RETURNING id, event_id`;
  return r[0] || null;
}

// One pinned message per game: pinning replaces the previous pin.
export async function setPinned(sql, messageId, eventId, pinned) {
  const res = await tx(sql, q => pinned
    ? [q`UPDATE game_messages SET pinned = false WHERE event_id = ${eventId} AND pinned AND id <> ${messageId}`,
       q`UPDATE game_messages SET pinned = true WHERE id = ${messageId} AND event_id = ${eventId} AND deleted_at IS NULL AND kind = 'user' RETURNING id`]
    : [q`UPDATE game_messages SET pinned = false WHERE id = ${messageId} AND event_id = ${eventId} RETURNING id`]);
  return Boolean(res[res.length - 1][0]);
}

// Admin: every message (deleted ones included, marked) for one game.
export async function adminMessages(sql, eventId) {
  const rows = await sql`SELECT m.id, m.event_id, m.author_id, a.full_name AS author_name, m.body, m.reply_to_id, m.pinned, m.kind, m.created_at, m.deleted_at,
      NULL::bigint AS reply_author_id, NULL::text AS reply_author_name, NULL::text AS reply_body
    FROM game_messages m JOIN roster_signups a ON a.id = m.author_id WHERE m.event_id = ${eventId} ORDER BY m.created_at, m.id LIMIT 1000`;
  // Admins see deleted text too (moderation), so present without blanking.
  return rows.map(r => ({ ...presentMessage({ ...r, deleted_at: null }), deleted: Boolean(r.deleted_at), deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null }));
}
