import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { settleEvent } from './events-store.mjs';
import { validateEvent, verifyRsvpToken, verifyUnsubToken, validPref, cleanComment, presentMemberEvent, weeklyStart, presentPast } from './events-core.mjs';
import { pastForMember, creditHostWorkouts, rateEvent } from './events-store.mjs';
import { notifyHostRsvp, runHostReminders, sendHostRosterNow } from './host-notify.mjs';
import { runSetupReminders } from './setup-reminders.mjs';
import { validateBody, parseSince, validMode, postAccess, canModerate, chatPhase, presentMessage, POST_REASONS, RATE_LIMIT_PER_MINUTE } from './chat-core.mjs';
import { loadGame, listMessages, pinnedMessage, messageCounts, postMessage, addSystemMessage, markRead, lastReadAt, getPrefs, setPrefs, unreadSummary, messageEvent, deleteMessage, setPinned } from './chat-store.mjs';
import { notifyPost, runChatDigests } from './chat-notify.mjs';
import { runLeadSeries, verifyLeadUnsubToken } from './lead-series.mjs';
import { runChargeReminders } from './charge-reminders.mjs';
import { createEvent, emailOwnerForReview, reviewLookup, decide, notifyRealtime, runDigests, notifyCancelled, publicSummary, memberEvents, myEvents, notifyDecision, captainRoster, setCheckin } from './events-store.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const sameOrigin = request => { const o = request.headers.get('origin'); return !o || o === new URL(request.url).origin; };
const autoApprove = () => process.env.AUTO_APPROVE_EVENTS === '1';

// Public: sport + headcount only. Day, time and location are never sent to non-members.
async function pub() {
  const rows = await publicSummary(sqlc());
  return reply({ totalGoing: rows.reduce((n, r) => n + r.going, 0), events: rows.map(r => ({ sport: r.sport, going: r.going })) });
}

async function members(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const sql = sqlc();
  const out = { events: (await memberEvents(sql, me.member_id)).map(presentMemberEvent), notifyPref: me.notify_pref, captain: me.captain_active === true, admin: me.is_admin === true,
    profile: { name: me.full_name, email: me.email, billingPeriod: me.billing_period, captainAddon: me.club_captain === true, memberSince: me.member_since } };
  if (me.captain_active) { await creditHostWorkouts(sql, me.member_id, me.account_id).catch(() => {}); out.mine = await myEvents(sql, me.account_id); }
  out.past = (await pastForMember(sql, me.member_id, me.captain_active ? me.account_id : null)).map(presentPast);
  // Group chat: grey total per game for the Games list, and the unread summary that drives the nav badges.
  try {
    out.chat = { counts: await messageCounts(sql, [...out.events, ...out.past].map(e => e.id)), unread: await unreadSummary(sql, me), me: me.member_id };
  } catch { console.error('Chat summary failed'); out.chat = { counts: {}, unread: { total: 0, perGame: {} }, me: me.member_id }; }
  return reply(out);
}

async function create(request) {
  const me = await currentMember(request);
  if (!me?.captain_active) return reply({ status: 'error', message: 'Captain access required.' }, 403);
  const body = await readBody(request);
  const v = validateEvent(body);
  if (!v.ok) return reply({ status: 'error', message: v.error }, 400);
  const weeks = Math.min(Math.max(Number(body.repeatWeeks) || 1, 1), 12);
  const lastStart = weeklyStart(v.value.startsAt, weeks - 1);
  if (me.cancel_at_period_end && me.current_period_end && lastStart >= new Date(me.current_period_end)) {
    return reply({ status: 'error', message: 'Your membership ends before that date. Pick a date inside your paid time, or keep your membership in your portal.' }, 400);
  }
  const sql = sqlc();
  const auto = autoApprove() || me.is_admin === true; // the owner does not need to approve his own games
  if (weeks > 1 && !auto) return reply({ status: 'error', message: 'Weekly repeats are available once your games post without review. Post one game now and repeat it after it is approved.' }, 400);
  const ev = await createEvent(sql, me.account_id, v.value, auto);
  if (!ev) return reply({ status: 'error', message: 'Not posted: this looks like a duplicate, or you have hit the limit (5 awaiting review, 10 per day). Try again later.' }, 429);
  if (auto) await notifyRealtime(sql, ev.id).catch(() => console.error('Realtime notify failed')); // members hear about the first one; later weeks ride the digest
  else await emailOwnerForReview(v.value, me.full_name, ev.reviewToken);
  let posted = 1;
  for (let k = 1; k < weeks; k++) {
    const next = validateEvent({ ...body, startNow: false, startsAt: weeklyStart(v.value.startsAt, k).toISOString() });
    if (!next.ok || !(await createEvent(sql, me.account_id, next.value, auto))) break;
    posted++;
  }
  return reply({ status: 'ok', eventStatus: ev.status, posted, requested: weeks });
}

async function cancel(request) {
  const me = await currentMember(request);
  if (!me?.captain_active) return reply({ status: 'error', message: 'Captain access required.' }, 403);
  const { id } = await readBody(request);
  const rows = await sqlc()`UPDATE events SET status = 'cancelled' WHERE id = ${Number(id) || 0}
    AND created_by_account_id = ${me.account_id} AND status IN ('pending', 'approved') RETURNING id, status`;
  if (!rows[0]) return reply({ status: 'error', message: 'Event not found.' }, 404);
  await notifyCancelled(sqlc(), rows[0].id).catch(() => {});
  return reply({ status: 'ok' });
}

// Resolves who is RSVPing: a signed email link (no login) or a logged-in member session.
async function rsvpActor(request, params, body) {
  const e = Number(params.e ?? body.e), m = Number(params.m ?? body.m), t = params.t ?? body.t;
  const sql = sqlc();
  if (t) {
    if (!e || !m || !verifyRsvpToken(process.env, e, m, t)) return null;
    const rows = await sql`SELECT id FROM roster_signups WHERE id = ${m} AND payment_status = 'paid'`;
    return rows[0] ? { eventId: e, memberId: m } : null;
  }
  const me = await currentMember(request, sql);
  return me && e ? { eventId: e, memberId: me.member_id } : null;
}

async function rsvpDetail(request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const actor = await rsvpActor(request, params, {});
  if (!actor) return reply({ status: 'error', message: 'This link is invalid, or your membership is not active.' }, 403);
  const rows = await sqlc()`SELECT e.id, e.sport, e.starts_at, e.location_name, e.lat, e.lng, e.notes, e.capacity, e.sub_spots,
      (SELECT json_build_object('n', cr.full_name, 's', CASE WHEN cr.avatar IS NOT NULL THEN cr.public_slug END, 'b', cr.badge_verified_at IS NOT NULL) FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_info,
      NOT EXISTS (SELECT 1 FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id AND cr.captain_active IS TRUE) AS needs_captain,
      (SELECT cr.full_name FROM captain_accounts ca JOIN roster_signups cr ON cr.id = ca.roster_signup_id WHERE ca.id = e.created_by_account_id) AS captain_full_name,
      (SELECT coalesce(array_agg(s.full_name ORDER BY r.created_at), '{}') FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS attendee_names,
      (SELECT coalesce(json_agg(json_build_object('n', s.full_name, 's', CASE WHEN s.avatar IS NOT NULL THEN s.public_slug END, 'c', coalesce(s.captain_active, false), 'b', s.badge_verified_at IS NOT NULL, 'r', r.role) ORDER BY r.created_at), '[]'::json) FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id) AS attendee_info,
      (SELECT count(*)::int FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = e.id AND r.role = 'player') AS going,
      EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${actor.memberId}) AS me,
      (SELECT r.role FROM event_rsvps r WHERE r.event_id = e.id AND r.roster_signup_id = ${actor.memberId}) AS my_role
    FROM events e WHERE e.id = ${actor.eventId} AND e.status = 'approved' AND e.starts_at > now() - interval '3 hours'`;
  return rows[0] ? reply({ status: 'ok', event: presentMemberEvent(rows[0]) }) : reply({ status: 'error', message: 'This event is no longer available.' }, 404);
}

async function rsvpSet(request) {
  if (!sameOrigin(request)) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  const body = await readBody(request);
  const actor = await rsvpActor(request, {}, body);
  if (!actor) return reply({ status: 'error', message: 'This link is invalid, or your membership is not active.' }, 403);
  const sql = sqlc();
  const ok = await sql`SELECT starts_at FROM events WHERE id = ${actor.eventId} AND status = 'approved' AND starts_at > now() - interval '3 hours'`;
  if (!ok[0]) return reply({ status: 'error', message: 'This event is no longer available.' }, 404);
  if (body.going !== false) {
    const m = await sql`SELECT cancel_at_period_end, current_period_end FROM roster_signups WHERE id = ${actor.memberId}`;
    if (m[0]?.cancel_at_period_end && m[0].current_period_end && new Date(ok[0].starts_at) >= new Date(m[0].current_period_end)) {
      return reply({ status: 'error', message: 'Your membership ends before this session. Keep your membership in your portal to join it.' }, 409);
    }
  }
  let changed = false;
  if (body.going === false) changed = (await sql`DELETE FROM event_rsvps WHERE event_id = ${actor.eventId} AND roster_signup_id = ${actor.memberId} RETURNING 1`).length > 0;
  else {
    // The role is decided in one statement: player while there is room, then sub, then waitlist.
    await sql`INSERT INTO event_rsvps (event_id, roster_signup_id, role)
      SELECT e.id, ${actor.memberId},
        CASE WHEN e.capacity IS NULL OR (SELECT count(*) FROM event_rsvps WHERE event_id = e.id AND role = 'player') < e.capacity THEN 'player'
             WHEN (SELECT count(*) FROM event_rsvps WHERE event_id = e.id AND role = 'sub') < coalesce(e.sub_spots, 0) THEN 'sub'
             ELSE 'wait' END
      FROM events e WHERE e.id = ${actor.eventId}
      ON CONFLICT DO NOTHING RETURNING 1`.then(r => { changed = r.length > 0; });
  }
  // Re-sort everyone (promotes from sub/waitlist after a cancel, and corrects a simultaneous last-spot race).
  await settleEvent(sql, actor.eventId);
  if (changed) await notifyHostRsvp(sql, actor.eventId, actor.memberId, body.going !== false); // tells the host who is in or out, with the full roster
  const mine = (await sql`SELECT role FROM event_rsvps WHERE event_id = ${actor.eventId} AND roster_signup_id = ${actor.memberId}`)[0];
  if (changed) await addSystemMessage(sql, { eventId: actor.eventId, memberId: actor.memberId, action: body.going === false ? 'cancel' : 'reserve', role: mine?.role });
  const names = await sql`SELECT s.full_name, CASE WHEN s.avatar IS NOT NULL THEN s.public_slug END AS slug, coalesce(s.captain_active, false) AS captain, s.badge_verified_at IS NOT NULL AS badass, r.role
    FROM event_rsvps r JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid' WHERE r.event_id = ${actor.eventId} ORDER BY r.created_at`;
  const shown = presentMemberEvent({ attendee_names: names.filter(n => n.role === 'player').map(n => n.full_name), attendee_info: names.map(n => ({ n: n.full_name, s: n.slug, c: n.captain, b: n.badass, r: n.role })) });
  return reply({ status: 'ok', going: shown.people.length, me: Boolean(mine), myRole: mine?.role || null, attendees: shown.attendees, people: shown.people, subs: shown.subs, waitlist: shown.waitlist });
}

async function reviewGet(request) {
  const token = new URL(request.url).searchParams.get('token') || '';
  const ev = token.length > 20 ? await reviewLookup(sqlc(), token) : null;
  return ev ? reply({ status: 'ok', event: ev }) : reply({ status: 'error', message: 'Review link not found.' }, 404);
}

async function reviewPost(request) {
  if (!sameOrigin(request)) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  const body = await readBody(request);
  const { token, decision } = body;
  if (typeof token !== 'string' || token.length < 20 || !['approve', 'reject'].includes(decision)) return reply({ status: 'error', message: 'Invalid request.' }, 400);
  const comment = cleanComment(body.comment);
  if (decision === 'reject' && !comment) return reply({ status: 'error', message: 'Add a reason so the Captain knows what to change.' }, 400);
  const sql = sqlc();
  const id = await decide(sql, token, decision, comment);
  if (!id) return reply({ status: 'error', message: 'Already decided, or link not found.' }, 409);
  if (decision === 'approve') await notifyRealtime(sql, id).catch(() => console.error('Realtime notify failed'));
  await notifyDecision(sql, id, decision, comment).catch(() => console.error('Decision email failed'));
  return reply({ status: 'ok', decision });
}

// Captain-only: attendees of one of their approved events (first name + last initial) with check-in state.
async function roster(request) {
  const me = await currentMember(request);
  if (!me?.captain_active) return reply({ status: 'error', message: 'Captain access required.' }, 403);
  const id = Number(new URL(request.url).searchParams.get('id')) || 0;
  const rows = id ? await captainRoster(sqlc(), me.account_id, id) : null;
  return rows ? reply({ status: 'ok', roster: rows }) : reply({ status: 'error', message: 'Event not found.' }, 404);
}

// Captain-only: email themselves the current roster for one of their events, with the one-tap link to open it.
async function rosterEmail(request) {
  const me = await currentMember(request);
  if (!me?.captain_active) return reply({ status: 'error', message: 'Captain access required.' }, 403);
  const { id } = await readBody(request);
  const ok = await sendHostRosterNow(sqlc(), me.account_id, Number(id) || 0).catch(() => false);
  return ok ? reply({ status: 'ok' }) : reply({ status: 'error', message: 'Could not send. Check the event is approved and try again.' }, 400);
}

async function rate(request) {
  if (!sameOrigin(request)) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const b = await readBody(request);
  const stars = b.stars == null ? undefined : Number(b.stars), again = b.again == null ? undefined : b.again === true;
  if (stars !== undefined && !(Number.isInteger(stars) && stars >= 1 && stars <= 5)) return reply({ status: 'error', message: 'Pick 1 to 5 stars.' }, 400);
  if (stars === undefined && again === undefined) return reply({ status: 'error', message: 'Nothing to save.' }, 400);
  const ok = await rateEvent(sqlc(), me.member_id, me.captain_active ? me.account_id : null, Number(b.id) || 0, { stars, again });
  return ok ? reply({ status: 'ok' }) : reply({ status: 'error', message: 'You can rate a game you joined, after it starts.' }, 403);
}

async function checkin(request) {
  const me = await currentMember(request);
  if (!me?.captain_active) return reply({ status: 'error', message: 'Captain access required.' }, 403);
  const { id, memberId, checked } = await readBody(request);
  const ok = await setCheckin(sqlc(), me.account_id, Number(id) || 0, Number(memberId) || 0, checked !== false);
  return ok ? reply({ status: 'ok', checked: checked !== false }) : reply({ status: 'error', message: 'Attendee not found.' }, 404);
}

async function prefs(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const { pref } = await readBody(request);
  if (!validPref(pref)) return reply({ status: 'error', message: 'Choose real time, daily, weekly or off.' }, 400);
  await sqlc()`UPDATE roster_signups SET notify_pref = ${pref} WHERE id = ${me.member_id}`;
  return reply({ status: 'ok', notifyPref: pref });
}

// One-click unsubscribe from game emails. GET shows a confirm button (so link scanners can't
// unsubscribe anyone); POST turns game emails off for that member only.
function htmlPage(title, body, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Mansfield Athletic Club</title></head><body style="margin:0;background:#08080A;color:#F4F4F6;font-family:Arial,sans-serif"><div style="max-width:480px;margin:48px auto;padding:24px;background:#111114;border:1px solid #232329"><div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div><h1 style="font-size:22px;text-transform:uppercase">${title}</h1>${body}</div></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const badLink = () => htmlPage('This link is not valid', '<p>Use the link from the newest game email, or log in to the member portal and choose Off under Email me.</p>', 400);

async function unsubscribePage(request) {
  const url = new URL(request.url); const m = url.searchParams.get('m'), t = url.searchParams.get('t');
  if (!verifyUnsubToken(process.env, m, t)) return badLink();
  const q = `m=${encodeURIComponent(m)}&t=${encodeURIComponent(t)}`;
  return htmlPage('Turn off game emails?', `<p>You will stop getting game emails. You can still see games in the member portal, and you can turn emails back on there.</p><form method="POST" action="/api/events?action=unsubscribe-set&amp;${q}"><button type="submit" style="background:#D9A441;color:#08080A;border:0;padding:12px 18px;font:700 13px Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;cursor:pointer">Turn off game emails</button></form>`);
}
async function unsubscribeSet(request) {
  const url = new URL(request.url); const m = url.searchParams.get('m'), t = url.searchParams.get('t');
  if (!verifyUnsubToken(process.env, m, t)) return badLink();
  await sqlc()`UPDATE roster_signups SET notify_pref = 'off' WHERE id = ${m}`;
  return htmlPage("You're unsubscribed", '<p>You will no longer get game emails. You can still see games in the member portal, and you can turn emails back on there.</p>');
}

// One-click unsubscribe from the lead email series. Same pattern: GET shows a button, POST makes the change.
async function leadUnsubPage(request) {
  const url = new URL(request.url); const m = url.searchParams.get('m'), t = url.searchParams.get('t');
  if (!verifyLeadUnsubToken(process.env, m, t)) return htmlPage('This link is not valid', '<p>Reply to any email from us and we will stop them.</p>', 400);
  const q = `m=${encodeURIComponent(m)}&t=${encodeURIComponent(t)}`;
  return htmlPage('Stop these emails?', `<p>You will stop getting emails about finishing your Mansfield Athletic Club signup.</p><form method="POST" action="/api/events?action=lead-unsubscribe-set&amp;${q}"><button type="submit" style="background:#D9A441;color:#08080A;border:0;padding:12px 18px;font:700 13px Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;cursor:pointer">Stop these emails</button></form>`);
}
async function leadUnsubSet(request) {
  const url = new URL(request.url); const m = url.searchParams.get('m'), t = url.searchParams.get('t');
  if (!verifyLeadUnsubToken(process.env, m, t)) return htmlPage('This link is not valid', '<p>Reply to any email from us and we will stop them.</p>', 400);
  await sqlc()`UPDATE roster_signups SET series_unsubscribed_at = now() WHERE id = ${m}`;
  return htmlPage("You're unsubscribed", '<p>You will not get any more of these emails.</p>');
}

// ---- Game group chat. One board per game; every route needs a signed-in paid member. ----
const noContent = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
const gameId = request => Number(new URL(request.url).searchParams.get('id')) || 0;

async function chatAuth(request) {
  const me = await currentMember(request);
  return me ? { me } : { res: reply({ status: 'error', message: 'Please log in.' }, 401) };
}

// READ: any signed-in paid member, reserved or not. `?since=<id or ISO>` returns only newer posts (204 when none).
async function chatGet(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const { me } = a, sql = sqlc(), id = gameId(request);
  const game = id ? await loadGame(sql, id, me.member_id) : null;
  if (!game) return reply({ status: 'error', message: 'This game is not available.' }, 404);
  const sinceRaw = new URL(request.url).searchParams.get('since');
  const since = parseSince(sinceRaw);
  const limit = Math.min(Math.max(Number(new URL(request.url).searchParams.get('limit')) || 100, 1), 100);
  const messages = await listMessages(sql, id, { since, limit });
  if (since && !messages.length) return noContent();
  const access = postAccess({ me, event: game, rsvpRole: game.rsvp_role });
  const opt = { captainMemberId: game.captain_member_id };
  const out = { status: 'ok', messages: messages.map(m => presentMessage(m, opt)), canPost: access.ok, postReason: access.ok ? null : access.reason,
    phase: chatPhase(game.starts_at), moderator: canModerate({ me, event: game }), me: Number(me.member_id) };
  if (!since) {
    const [pin, read, prefs] = await Promise.all([pinnedMessage(sql, id), game.rsvp_role ? lastReadAt(sql, id, me.member_id) : null, getPrefs(sql, id, me.member_id)]);
    out.pinned = pin ? presentMessage(pin, opt) : null;
    // Unread starts at whichever is later: my last read, or when I got my spot. No spot, no unread tracking.
    out.lastReadAt = game.rsvp_role ? new Date(Math.max(new Date(read || 0).getTime(), new Date(game.rsvp_at || 0).getTime())).toISOString() : null;
    out.mode = prefs.mode;
    out.game = { id: game.id, sport: game.sport, starts_at: game.starts_at, location_name: game.location_name, going: game.going, capacity: game.capacity, my_role: game.rsvp_role || null };
  }
  return reply(out);
}

// POST: only someone holding a spot, the game's Captain, or an admin. Trimmed, capped at 1000 characters, 10 a minute.
async function chatPost(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const { me } = a, sql = sqlc(), b = await readBody(request), id = Number(b.id) || 0;
  const game = id ? await loadGame(sql, id, me.member_id) : null;
  if (!game) return reply({ status: 'error', message: 'This game is not available.' }, 404);
  const access = postAccess({ me, event: game, rsvpRole: game.rsvp_role });
  if (!access.ok) return reply({ status: 'error', message: POST_REASONS[access.reason] || 'You cannot post here.', reason: access.reason }, 403);
  const v = validateBody(b.body);
  if (!v.ok) return reply({ status: 'error', message: v.error }, 400);
  const res = await postMessage(sql, { eventId: id, memberId: me.member_id, body: v.body, replyToId: Number(b.replyTo) || null });
  if (res.limited) return reply({ status: 'error', message: `Slow down. ${RATE_LIMIT_PER_MINUTE} messages a minute is the limit.`, reason: 'rate' }, 429);
  const message = presentMessage(res.row, { captainMemberId: game.captain_member_id });
  await notifyPost(sql, { game, msg: { body: v.body, reply_author_id: res.row.reply_author_id }, authorId: me.member_id, authorName: me.full_name, authorIsStaff: access.isCaptain || access.isAdmin });
  return reply({ status: 'ok', message });
}

async function chatRead(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const { me } = a, sql = sqlc(), id = Number((await readBody(request)).id) || 0;
  const game = id ? await loadGame(sql, id, me.member_id) : null;
  if (!game) return reply({ status: 'error', message: 'This game is not available.' }, 404);
  if (game.rsvp_role) await markRead(sql, id, me.member_id); // unreserved games keep no read state
  return reply({ status: 'ok' });
}

async function chatPrefsGet(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const sql = sqlc(), id = gameId(request);
  if (!id || !(await loadGame(sql, id, a.me.member_id))) return reply({ status: 'error', message: 'This game is not available.' }, 404);
  return reply({ status: 'ok', ...(await getPrefs(sql, id, a.me.member_id)) });
}
async function chatPrefsPut(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const sql = sqlc(), b = await readBody(request), id = Number(b.id) || 0;
  if (!validMode(b.mode)) return reply({ status: 'error', message: 'Choose all, mentions or mute.' }, 400);
  if (!id || !(await loadGame(sql, id, a.me.member_id))) return reply({ status: 'error', message: 'This game is not available.' }, 404);
  return reply({ status: 'ok', ...(await setPrefs(sql, id, a.me.member_id, b.mode)) });
}

// { total, perGame } for the nav badges. `?counts=1` adds each upcoming game's message total for the Games list.
async function chatUnread(request) {
  const a = await chatAuth(request); if (a.res) return a.res;
  const sql = sqlc(), out = { status: 'ok', ...(await unreadSummary(sql, a.me)) };
  if (new URL(request.url).searchParams.get('counts') === '1') {
    const ids = (await sql`SELECT id FROM events WHERE status = 'approved' AND starts_at > now() - interval '60 days'`).map(r => r.id);
    out.counts = await messageCounts(sql, ids);
  }
  return reply(out);
}

// Moderation by the game's Captain or an admin: delete a message (soft) and pin or unpin one.
async function moderated(request, body) {
  const a = await chatAuth(request); if (a.res) return a;
  const sql = sqlc(), msgId = Number(body.id) || 0;
  const ev = msgId ? await messageEvent(sql, msgId) : null;
  if (!ev) return { res: reply({ status: 'error', message: 'Message not found.' }, 404) };
  if (!canModerate({ me: a.me, event: ev })) return { res: reply({ status: 'error', message: 'Only the Captain or an admin can do that.' }, 403) };
  return { sql, ev, msgId };
}
async function chatDelete(request) {
  const m = await moderated(request, { id: new URL(request.url).searchParams.get('id') }); if (m.res) return m.res;
  return (await deleteMessage(m.sql, m.msgId)) ? reply({ status: 'ok' }) : reply({ status: 'error', message: 'Message not found.' }, 404);
}
async function chatPin(request) {
  const body = await readBody(request);
  const m = await moderated(request, body); if (m.res) return m.res;
  const ok = await setPinned(m.sql, m.msgId, m.ev.event_id, body.pinned !== false);
  return ok ? reply({ status: 'ok', pinned: body.pinned !== false }) : reply({ status: 'error', message: 'Message not found.' }, 404);
}

const routes = {
  public: ['GET', pub], members: ['GET', members], create: ['POST', create], cancel: ['POST', cancel],
  'rsvp-get': ['GET', rsvpDetail], rsvp: ['POST', rsvpSet], 'review-get': ['GET', reviewGet], review: ['POST', reviewPost], prefs: ['POST', prefs],
  roster: ['GET', roster], checkin: ['POST', checkin], rate: ['POST', rate], 'roster-email': ['POST', rosterEmail],
  unsubscribe: ['GET', unsubscribePage], 'unsubscribe-set': ['POST', unsubscribeSet], 'lead-unsubscribe': ['GET', leadUnsubPage], 'lead-unsubscribe-set': ['POST', leadUnsubSet],
  'chat-get': ['GET', chatGet], 'chat-post': ['POST', chatPost], 'chat-read': ['POST', chatRead], 'chat-unread': ['GET', chatUnread],
  'chat-prefs': { GET: chatPrefsGet, PUT: chatPrefsPut }, 'chat-delete': ['DELETE', chatDelete], 'chat-pin': ['PATCH', chatPin],
};

export async function handle(request) {
  const route = routes[new URL(request.url).searchParams.get('action')];
  if (!route) return reply({ status: 'error', message: 'Not found.' }, 404);
  // A route is [METHOD, fn] or { GET: fn, PUT: fn } when one action serves several methods.
  const fn = Array.isArray(route) ? (request.method === route[0] ? route[1] : null) : route[request.method];
  if (!fn) return new Response(null, { status: 405, headers: { Allow: Array.isArray(route) ? route[0] : Object.keys(route).join(', ') } });
  if (request.method !== 'GET' && !sameOrigin(request)) return reply({ status: 'error', message: 'Bad origin.' }, 403);
  if (!process.env.DATABASE_URL) return reply({ status: 'error', message: 'Not available.' }, 503);
  try { return await fn(request); }
  catch { console.error('Events request failed'); return reply({ status: 'error', message: 'Something went wrong.' }, 500); }
}

// Vercel Cron (daily). Requires CRON_SECRET; Vercel sends it as a Bearer token.
export async function cron(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  if (!process.env.DATABASE_URL) return reply({ status: 'error' }, 503);
  // ?job=reminders is the frequent run (host roster reminders only); the daily run does everything.
  let hostReminders = 0;
  try { hostReminders = await runHostReminders(sqlc()); } catch { console.error('Host reminders failed'); }
  let leadSeries = 0;
  try { leadSeries = await runLeadSeries(sqlc()); } catch { console.error('Lead series failed'); }
  let chargeReminders = 0;
  try { chargeReminders = await runChargeReminders(sqlc()); } catch { console.error('Charge reminders failed'); }
  let chatDigests = 0;
  try { chatDigests = await runChatDigests(sqlc()); } catch { console.error('Chat digests failed'); }
  if (new URL(request.url).searchParams.get('job') === 'reminders') return reply({ status: 'ok', hostReminders, chatDigests, leadSeries, chargeReminders });
  const sent = await runDigests(sqlc());
  let reminders = 0;
  try { reminders = await runSetupReminders(sqlc()); } catch { console.error('Setup reminders failed'); }
  return reply({ status: 'ok', sent, reminders, hostReminders, chatDigests, leadSeries, chargeReminders });
}
