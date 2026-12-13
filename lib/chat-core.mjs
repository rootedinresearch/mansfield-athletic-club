// Pure rules for the game group chat: permissions, text cleaning, mentions, unread counts, rate limit.
// No database or network here, so every rule is unit tested (tests/game-chat.test.mjs).
import { shortName } from './events-core.mjs';

export const MAX_BODY = 1000;
export const RATE_LIMIT_PER_MINUTE = 10;
// A game's chat takes new posts until its start plus this many days. After that it stays readable, read-only.
export const CHAT_READONLY_AFTER_DAYS = 7;
// Unread tracking looks back this far from now, so a long-finished game never keeps a badge alive.
export const UNREAD_WINDOW_DAYS = CHAT_READONLY_AFTER_DAYS + 1;
export const MODES = ['all', 'mentions', 'mute'];
export const DIGEST_MINUTES = 15;
export const QUICK_REPLIES = ['Running late', 'Need a ride', 'Bringing gear'];
const DAY = 86400000;

export const validMode = m => MODES.includes(m);

// Control characters (except newline) are dropped; runs of blank lines and spaces collapse; the result is trimmed.
// Output is plain text. Every screen renders it with textContent and every email escapes it, so nothing is stored escaped.
export function cleanBody(input) {
  const s = String(input ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s;
}
export function validateBody(input) {
  const body = cleanBody(input);
  if (!body) return { ok: false, error: 'Write something first.' };
  if (body.length > MAX_BODY) return { ok: false, error: `Keep it under ${MAX_BODY} characters.` };
  return { ok: true, body };
}

export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 'open' takes posts, 'readonly' is past the window.
export function chatPhase(startsAt, now = new Date()) {
  return new Date(startsAt).getTime() + CHAT_READONLY_AFTER_DAYS * DAY > now.getTime() ? 'open' : 'readonly';
}

// Who may read: any signed-in paid member (the caller passes the session; no session means no read).
export const canRead = me => Boolean(me && me.member_id);

// Who may post: anyone holding a spot (reserved, waitlisted or sub) on that game, that game's Captain, and an admin.
// `rsvpRole` is the member's event_rsvps.role or null/undefined when they have no reservation.
export function postAccess({ me, event, rsvpRole, now = new Date() }) {
  if (!canRead(me) || !event) return { ok: false, reason: 'login' };
  if (event.status !== 'approved') return { ok: false, reason: 'unavailable' };
  const isCaptain = event.created_by_account_id != null && String(event.created_by_account_id) === String(me.account_id);
  const isAdmin = me.is_admin === true;
  if (chatPhase(event.starts_at, now) !== 'open') return { ok: false, reason: 'readonly' };
  if (rsvpRole || isCaptain || isAdmin) return { ok: true, isCaptain, isAdmin };
  return { ok: false, reason: 'reserve' };
}
export const POST_REASONS = {
  login: 'Please log in.', unavailable: 'This game is not available.', readonly: 'This chat is closed. It is read-only now.',
  reserve: 'Reserve a spot to post.',
};

// Moderation: admin anywhere, the Captain on their own games.
export const canModerate = ({ me, event }) => Boolean(me && event && (me.is_admin === true
  || (event.created_by_account_id != null && String(event.created_by_account_id) === String(me.account_id))));

// 10 posts a minute per member. `recent` is how many they posted in the last 60 seconds.
export const overRateLimit = recent => Number(recent) >= RATE_LIMIT_PER_MINUTE;
export function rateLimitedByTimes(times, now = new Date()) {
  return overRateLimit(times.filter(t => now.getTime() - new Date(t).getTime() < 60000).length);
}

// "@Kevin" or "@Kevin S." mentions the member whose first name is Kevin (case-insensitive, whole word).
// If the mention names a last initial, it must match theirs.
export function mentionsMember(body, fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  const first = parts[0].replace(/[^\p{L}\p{N}]/gu, ''), last = parts.length > 1 ? parts[parts.length - 1][0].toLowerCase() : '';
  if (!first) return false;
  const esc = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}@])@${esc}(?![\\p{L}\\p{N}])(?:[ ]+([\\p{L}])\\.?(?![\\p{L}\\p{N}]))?`, 'giu');
  let m;
  while ((m = re.exec(String(body || '')))) {
    if (!m[2] || !last || m[2].toLowerCase() === last) return true;
  }
  return false;
}

// Does this message count toward my "mentions" feed: it @mentions me, or replies to one of my messages?
export const isForMe = (msg, me) => (msg.reply_author_id != null && String(msg.reply_author_id) === String(me.member_id)) || mentionsMember(msg.body, me.full_name);

// Unread counts. `rows` are candidate messages (any game); `games` maps eventId -> { reserved, mode, lastReadAt }.
// A message counts when: it is a user post (not a system line), not deleted, not mine, newer than my last read, in a game where
// I hold a spot, and the game is not muted. In 'mentions' mode only messages that @mention me or reply to me count.
export function countUnread({ rows, games, me }) {
  const perGame = {};
  for (const m of rows) {
    const g = games[m.event_id] ?? games[String(m.event_id)];
    if (!g || !g.reserved || g.mode === 'mute') continue;
    if (m.deleted_at || (m.kind && m.kind !== 'user')) continue;
    if (String(m.author_id) === String(me.member_id)) continue;
    if (g.lastReadAt && new Date(m.created_at).getTime() <= new Date(g.lastReadAt).getTime()) continue;
    if (g.mode === 'mentions' && !isForMe(m, me)) continue;
    perGame[m.event_id] = (perGame[m.event_id] || 0) + 1;
  }
  const total = Object.values(perGame).reduce((a, b) => a + b, 0);
  return { total, perGame };
}

// Parses ?since=: a message id (digits) or an ISO time. Returns { id } | { at } | null.
export function parseSince(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^\d{1,15}$/.test(s)) return { id: Number(s) };
  const t = new Date(s);
  return Number.isNaN(t.getTime()) ? null : { at: t.toISOString() };
}

export const badgeText = n => (n > 9 ? '9+' : String(Math.max(0, Number(n) || 0)));

// System lines written when someone reserves or cancels.
export function systemLine({ name, action, going, capacity, role }) {
  const who = shortName(name);
  if (action === 'cancel') {
    const spots = capacity ? Math.max(capacity - going, 0) : null;
    return `${who} cancelled · ${going} in${spots === null ? '' : `, ${spots} ${spots === 1 ? 'spot' : 'spots'} left`}`;
  }
  if (role === 'wait') return `${who} joined the waitlist`;
  if (role === 'sub') return `${who} joined as a sub`;
  const spots = capacity ? Math.max(capacity - going, 0) : null;
  return `${who} reserved a spot · ${going} in${spots === null ? '' : `, ${spots} ${spots === 1 ? 'spot' : 'spots'} left`}`;
}

// Shapes a DB row for the client. Names are first name + last initial; admins and Captains are flagged for the gold avatar.
export function presentMessage(row, { captainMemberId = null } = {}) {
  const isCaptain = captainMemberId != null && String(row.author_id) === String(captainMemberId);
  return {
    id: Number(row.id), eventId: Number(row.event_id), authorId: Number(row.author_id), author: shortName(row.author_name),
    captain: isCaptain, kind: row.kind || 'user', body: row.deleted_at ? '' : row.body, replyToId: row.reply_to_id == null ? null : Number(row.reply_to_id),
    replyAuthorId: row.reply_author_id == null ? null : Number(row.reply_author_id), replyAuthor: row.reply_author_name ? shortName(row.reply_author_name) : null,
    replyBody: row.reply_body ? String(row.reply_body).slice(0, 120) : null,
    pinned: Boolean(row.pinned), createdAt: new Date(row.created_at).toISOString(), deleted: Boolean(row.deleted_at),
  };
}

// Why (if at all) a new post emails one member right away. `msg` = { body, reply_author_id }, `to` = { member_id, full_name, mode }.
// mute: never. @mention or reply to them: 'all' and 'mentions'. Captain or admin post: 'all' only. Never the author.
export function immediateReason({ msg, to, authorId, authorIsStaff }) {
  if (String(to.member_id) === String(authorId) || to.mode === 'mute') return null;
  if (msg.reply_author_id != null && String(msg.reply_author_id) === String(to.member_id)) return 'reply';
  if (mentionsMember(msg.body, to.full_name)) return 'mention';
  if (authorIsStaff && to.mode === 'all') return 'staff';
  return null;
}
