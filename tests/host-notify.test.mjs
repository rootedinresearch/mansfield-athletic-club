import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent } from '../lib/events-core.mjs';
import { hostRosterEmail, notifyHostRsvp, runHostReminders, sendHostRosterNow, REMINDER_LEAD_MINUTES } from '../lib/host-notify.mjs';

const ev = { id: 5, sport: 'Ultimate frisbee', starts_at: '2026-12-06T21:30:00Z', location_name: 'Chandler Park', lat: 32.6, lng: -97.1, capacity: 10, host_name: 'Greg Hladik', host_email: 'host@mac-club.dev', account_id: 3, host_member_id: 1, status: 'approved' };
const roster = { players: ['Sam S.', 'Dan R.'], subs: ['Joe T.'], waitlist: [] };

test('create: a time 15 minutes out is allowed; clearly past times are not; Start now ignores the 15-minute step', () => {
  const now = new Date('2026-12-06T20:07:30Z');
  const base = { sport: 'Soccer', locationName: 'Park', lat: 32.5, lng: -97.1 };
  assert.equal(validateEvent({ ...base, startsAt: '2026-12-06T20:30:00Z' }, now).ok, true);
  assert.equal(validateEvent({ ...base, startsAt: '2026-12-06T20:00:00Z' }, now).ok, false); // 7.5 minutes ago
  const n = validateEvent({ ...base, startNow: true }, now);
  assert.equal(n.ok, true); assert.equal(n.value.startsAt, '2026-12-06T20:07:00.000Z'); // current minute, off the 15-minute grid
  assert.match(validateEvent({ ...base, startsAt: '2026-12-05T20:00:00Z' }, now).error, /already passed/);
});

test('host email: RSVP change names who is in or out and lists the whole roster with a login link to the event', () => {
  const link = 'https://x.test/portal?token=abc&mode=magic#ev-5';
  const inn = hostRosterEmail({ ev, roster, link, kind: 'change', change: { name: 'Sam S.', going: true } });
  assert.match(inn.subject, /Sam S\. is in: Ultimate frisbee/); assert.match(inn.subject, /2 of 10 spots/);
  assert.match(inn.text, /IN \(2\)\n {2}- Sam S\.\n {2}- Dan R\./); assert.match(inn.text, /SUBS \(1\)/); assert.ok(inn.text.includes(link)); assert.ok(inn.html.includes('#ev-5'));
  assert.match(hostRosterEmail({ ev, roster, link, kind: 'change', change: { name: 'Dan R.', going: false } }).subject, /Dan R\. is out/);
  const rem = hostRosterEmail({ ev, roster, link, kind: 'reminder' });
  assert.match(rem.subject, new RegExp(`Starts in ${REMINDER_LEAD_MINUTES} minutes`)); assert.match(rem.text, /Here is who has RSVP'd/);
  assert.match(hostRosterEmail({ ev, roster: { players: [], subs: [], waitlist: [] }, link, kind: 'reminder' }).text, /Nobody yet/);
});

// A tiny fake sql: records queries, answers by pattern.
const fake = answers => { const log = []; const f = async (strings, ...vals) => { const q = strings.join('?'); log.push({ q, vals }); for (const [re, rows] of answers) if (re.test(q)) return typeof rows === 'function' ? rows(vals) : rows; return []; }; f.log = log; return f; };
const env = { AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://x.test' };
const mailer = () => { const sent = []; return { sent, f: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } }; };

test('RSVP change emails the host (not when the host RSVPs to their own game)', async () => {
  const mk = () => fake([[/FROM events e JOIN captain_accounts/, [ev]], [/SELECT full_name FROM roster_signups/, [{ full_name: 'Sam Smith' }]], [/INSERT INTO captain_tokens/, []], [/FROM event_rsvps r JOIN roster_signups/, [{ full_name: 'Sam Smith', role: 'player' }]]]);
  const m = mailer();
  assert.equal(await notifyHostRsvp(mk(), 5, 22, true, env, m.f), true);
  assert.deepEqual(m.sent[0].to, ['host@mac-club.dev']); assert.match(m.sent[0].subject, /Sam S\. is in/); assert.match(m.sent[0].text, /portal\?token=.*#ev-5/);
  const m2 = mailer();
  assert.equal(await notifyHostRsvp(mk(), 5, 1, true, env, m2.f), false); assert.equal(m2.sent.length, 0);
  assert.equal(await notifyHostRsvp(fake([[/FROM events e JOIN captain_accounts/, [{ ...ev, status: 'pending' }]]]), 5, 22, true, env, m2.f), false);
  assert.equal(await notifyHostRsvp(() => { throw new Error('db'); }, 5, 22, true, env, m2.f), false); // never throws
});

test('15-minute reminder: claims the event first, sends once, releases the claim if the send fails', async () => {
  const sql = fake([[/SELECT e\.id FROM events e/, [{ id: 5 }]], [/INSERT INTO event_host_reminders/, [{ event_id: 5 }]], [/FROM events e JOIN captain_accounts/, [ev]], [/INSERT INTO captain_tokens/, []], [/FROM event_rsvps r JOIN roster_signups/, [{ full_name: 'Sam Smith', role: 'player' }]]]);
  const due = sql.log; const m = mailer();
  assert.equal(await runHostReminders(sql, env, m.f), 1);
  assert.match(m.sent[0].subject, /Starts in 15 minutes/); assert.deepEqual(m.sent[0].labels, ['host-roster', 'reminder']);
  assert.match(due[0].q, /e\.starts_at <= now\(\) \+/); assert.match(due[0].q, /NOT EXISTS \(SELECT 1 FROM event_host_reminders/);
  // a failed send releases the claim so the next run retries
  const sql2 = fake([[/SELECT e\.id FROM events e/, [{ id: 5 }]], [/INSERT INTO event_host_reminders/, [{ event_id: 5 }]], [/FROM events e JOIN captain_accounts/, [ev]], [/INSERT INTO captain_tokens/, []], [/FROM event_rsvps r/, []]]);
  assert.equal(await runHostReminders(sql2, env, async () => ({ ok: false, status: 500 })), 0);
  assert.ok(sql2.log.some(x => /DELETE FROM event_host_reminders/.test(x.q)));
  // already claimed by another run: nothing sent
  const sql3 = fake([[/SELECT e\.id FROM events e/, [{ id: 5 }]], [/INSERT INTO event_host_reminders/, []]]);
  const m3 = mailer(); assert.equal(await runHostReminders(sql3, env, m3.f), 0); assert.equal(m3.sent.length, 0);
});

test('Email me this roster: only the hosting Captain, only approved events', async () => {
  const base = [[/FROM events e JOIN captain_accounts/, [ev]], [/INSERT INTO captain_tokens/, []], [/FROM event_rsvps r/, []]];
  const m = mailer();
  assert.equal(await sendHostRosterNow(fake(base), 3, 5, env, m.f), true); assert.match(m.sent[0].subject, /Your roster/);
  assert.equal(await sendHostRosterNow(fake(base), 99, 5, env, m.f), false); // someone else's event
  assert.equal(m.sent.length, 1);
});

test('portal and API wiring: Start now button, roster email button, login keeps the event link, cron has a reminders job', async () => {
  const { readFile } = await import('node:fs/promises');
  const portal = await readFile(new URL('../portal.html', import.meta.url), 'utf8');
  assert.match(portal, /id="startNow"/); assert.match(portal, /startNow: cal\.isNow\(\)/); assert.match(portal, /Email me this roster/); assert.match(portal, /replaceState\(null, '', '\/portal' \+ location\.hash\)/);
  const api = await readFile(new URL('../lib/events-api.mjs', import.meta.url), 'utf8');
  assert.match(api, /'roster-email'/); assert.match(api, /job'\) === 'reminders'/); assert.match(api, /notifyHostRsvp/);
  assert.match(await readFile(new URL('../scripts/setup-services.mjs', import.meta.url), 'utf8'), /event_host_reminders/);
});
