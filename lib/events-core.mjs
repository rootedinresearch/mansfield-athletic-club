// Pure helpers for pickup events: validation, signed RSVP links, formatting, digest schedule.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SPORTS = ['Trail running', '3v3 basketball', '4v4 sand volleyball', 'Ultimate frisbee', 'Softball', 'Flag football',
  'Weighted-vest ruck', 'Pickleball', 'Soccer', 'Spikeball', 'Disc golf', 'Cycling', 'Strava segment challenge', 'Other'];
export const PREFS = ['realtime', 'daily', 'weekly', 'off'];
export const TZ = 'America/Chicago';
const DAY = 86400000;

export const validPref = p => PREFS.includes(p);

// Club-local (Chicago) wall-clock parts of an instant.
export function chicagoClock(d) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d);
  const get = t => Number(f.find(x => x.type === t).value);
  return { hour: get('hour'), minute: get('minute') };
}
// Same Chicago wall-clock time, `weeks` weeks later (stays 2:30 PM across the daylight-saving change).
export function weeklyStart(base, weeks) {
  const b = base instanceof Date ? base : new Date(base);
  const t = new Date(b.getTime() + weeks * 7 * 86400000);
  const want = chicagoClock(b), got = chicagoClock(t);
  let diff = (want.hour * 60 + want.minute) - (got.hour * 60 + got.minute);
  if (diff > 720) diff -= 1440; if (diff < -720) diff += 1440;
  return new Date(t.getTime() + diff * 60000);
}

// "Past games": a game moves here 90 minutes after it starts.
export const PAST_AFTER_MINUTES = 90;
export function presentPast(row) {
  const out = { id: row.id, sport: row.sport, starts_at: row.starts_at, location_name: row.location_name, lat: row.lat, lng: row.lng, notes: row.notes,
    capacity: row.capacity, sub_spots: row.sub_spots, captain: shortName(row.captain_full_name), hosted: Boolean(row.hosted), going: row.going, attended: row.attended,
    myStars: row.my_stars ?? null, myAgain: Boolean(row.my_again), joined: Boolean(row.joined || row.hosted),
    // The average is shown on every Past row ("4.6 rating"). Individual ratings are never shown.
    avgStars: row.avg_stars ?? null, ratingCount: row.rating_count || 0 };
  // Only the host sees how many asked to run it again.
  if (out.hosted) out.againCount = row.again_count || 0;
  return out;
}

// Start times: 15-minute steps, from 5:00 AM through 11:00 PM Chicago time.
export function validStartClock(d) {
  const { hour, minute } = chicagoClock(d);
  if (minute % 15 !== 0) return false;
  return hour >= 5 && (hour < 23 || (hour === 23 && minute === 0));
}

export function validateEvent(input, now = new Date()) {
  const i = input || {};
  const sport = String(i.sport || '');
  if (!SPORTS.includes(sport)) return { ok: false, error: 'Pick a sport from the list.' };
  // "Start now": the server uses the current minute, so the 15-minute step rule does not apply to it.
  const startNow = i.startNow === true;
  const startsAt = startNow ? new Date(Math.floor(now.getTime() / 60000) * 60000) : new Date(i.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, error: 'Pick a valid date and time.' };
  if (!startNow && !validStartClock(startsAt)) return { ok: false, error: 'Pick a start time between 5:00 AM and 11:00 PM, in 15-minute steps.' };
  // A time that is right now (or a few minutes ago, from a slow phone) is fine. Only clearly past times are rejected.
  if (startsAt.getTime() < now.getTime() - 5 * 60000) return { ok: false, error: 'That time has already passed. Pick a later time, or tap Start now.' };
  if (startsAt.getTime() > now.getTime() + 120 * DAY) return { ok: false, error: 'Events can be scheduled up to 120 days ahead.' };
  const locationName = String(i.locationName || '').trim();
  if (locationName.length < 2 || locationName.length > 120) return { ok: false, error: 'Add a location name (2 to 120 characters).' };
  const lat = Number(i.lat), lng = Number(i.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, error: 'Drop a pin on the map.' };
  const notes = String(i.notes || '').trim();
  if (notes.length > 500) return { ok: false, error: 'Notes can be up to 500 characters.' };
  const rawCap = i.capacity === undefined || i.capacity === null ? '' : String(i.capacity).trim();
  let capacity = null;
  if (rawCap !== '') {
    capacity = Number(rawCap);
    if (!Number.isInteger(capacity) || capacity < 2 || capacity > 200) return { ok: false, error: 'Spots must be a whole number from 2 to 200, or blank for no limit.' };
  }
  const rawSub = i.subSpots === undefined || i.subSpots === null ? '' : String(i.subSpots).trim();
  let subSpots = null;
  if (rawSub !== '' && rawSub !== '0') {
    subSpots = Number(rawSub);
    if (!Number.isInteger(subSpots) || subSpots < 1 || subSpots > 20) return { ok: false, error: 'Sub spots must be a whole number from 1 to 20, or blank for none.' };
  }
  return { ok: true, value: { sport, startsAt: startsAt.toISOString(), locationName, lat, lng, notes, capacity, subSpots } };
}

export const formatWhen = d => new Date(d).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ });
export const mapsLink = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

const secret = env => env.EVENT_LINK_SECRET || env.DATABASE_URL || '';

// One-tap RSVP links in emails: HMAC over (event, member). The link only opens a page; the
// I'm-in click is a POST, so mail scanners that prefetch links can't record an RSVP.
export function rsvpToken(env, eventId, memberId) {
  return createHmac('sha256', secret(env)).update(`rsvp.${eventId}.${memberId}`).digest('base64url');
}
export function verifyRsvpToken(env, eventId, memberId, token) {
  if (!secret(env) || typeof token !== 'string') return false;
  const a = Buffer.from(rsvpToken(env, eventId, memberId)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// One-click unsubscribe from game emails: HMAC over the member only. The link opens a page; the
// change is made by a POST from that page, so mail scanners that prefetch links can't unsubscribe anyone.
export function unsubToken(env, memberId) {
  return createHmac('sha256', secret(env)).update(`unsub.${memberId}`).digest('base64url');
}
export function verifyUnsubToken(env, memberId, token) {
  if (!secret(env) || typeof token !== 'string' || !memberId) return false;
  const a = Buffer.from(unsubToken(env, memberId)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function chicagoWeekday(now = new Date()) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: TZ }).format(now);
}

// Daily cron: daily-pref members every run, weekly-pref members on Mondays,
// real-time members only as catch-up for sends that failed at approval time.
export function digestAppliesToday(pref, now = new Date()) {
  if (pref === 'weekly') return chicagoWeekday(now) === 'Mon';
  return pref === 'daily' || pref === 'realtime';
}

// "Greg Hladik" -> "Greg H." Members only ever see first name + last initial of other members.
export function shortName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Member';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export const MAX_COMMENT = 1000;
export const cleanComment = s => String(s ?? '').trim().slice(0, MAX_COMMENT);

// Turns a DB row (with raw full names) into what a logged-in member may see.
export function presentMemberEvent(row) {
  const { captain_full_name, captain_info, attendee_names, attendee_info, ...rest } = row;
  const all = (attendee_info || []).map(a => ({ name: shortName(a.n), slug: a.s || null, captain: Boolean(a.c), badass: Boolean(a.b), role: a.r || 'player' }));
  const people = all.filter(a => a.role === 'player'), subs = all.filter(a => a.role === 'sub'), waitlist = all.filter(a => a.role === 'wait');
  const ci = captain_info || null;
  const captainPerson = ci ? { name: shortName(ci.n), slug: ci.s || null, captain: true, badass: Boolean(ci.b) } : null;
  return { ...rest, captain: shortName(captain_full_name), captainPerson, attendees: (attendee_names || []).map(shortName), people, subs, waitlist };
}

// Who is a player, a sub (alternate who steps in if someone no-shows) or on the waitlist. Players keep their place ahead
// of subs, subs ahead of the waitlist, each in sign-up order. `rows` come sorted by sign-up time. Returns [[id, role]] for
// the rows whose role changes.
export function settleRoles(rows, capacity, subSpots) {
  const rank = { player: 0, sub: 1, wait: 2 };
  const ordered = rows.map((r, i) => ({ ...r, i })).sort((a, b) => (rank[a.role] ?? 2) - (rank[b.role] ?? 2) || a.i - b.i);
  const cap = capacity ?? Infinity, subs = subSpots ?? 0;
  const out = [];
  ordered.forEach((r, n) => {
    const role = n < cap ? 'player' : n < cap + subs ? 'sub' : 'wait';
    if (role !== r.role) out.push([r.id, role]);
  });
  return out;
}
