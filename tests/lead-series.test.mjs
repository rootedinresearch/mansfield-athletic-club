import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SERIES, seriesState, inText, leadUnsubToken, verifyLeadUnsubToken, runLeadSeries, buildSeriesEmail, STALE_AFTER_HOURS, startOfTomorrowCT, withLegacyFirst } from '../lib/lead-series.mjs';
import { TEMPLATES, cleanTemplate } from '../lib/email-templates.mjs';

const now = new Date('2026-12-14T12:00:00Z');
const ago = h => new Date(now.getTime() - h * 3600e3).toISOString();
const state = (createdH, sentH = [], extra = {}, enabled = true) =>
  seriesState({ lead: { created: ago(createdH), paid: false, unsubscribed: false, qualified: true, ...extra }, sent: sentH.map((h, i) => ({ n: i + 1, sentAt: ago(h) })), now, enabled });

test('a fresh lead: email 1 is due an hour after the form, the rest wait', () => {
  const s = state(0.2);
  assert.equal(s.status, 'active'); assert.equal(s.next.n, 1); assert.equal(s.next.due, false);
  assert.equal(inText(s.next, now), 'today');
  assert.deepEqual(s.steps.map(x => x.state), ['next', 'later', 'later', 'later', 'later']);
  assert.equal(state(2).next.due, true); assert.equal(inText(state(2).next, now), 'sending soon');
});

test('badge bar: sent steps, the next one with days away, then the rest', () => {
  const s = state(60, [59, 12]); // day 2.5: emails 1 and 2 sent, email 3 is due at day 5
  assert.deepEqual(s.steps.map(x => x.state), ['sent', 'sent', 'next', 'later', 'later']);
  assert.equal(s.next.n, 3); assert.equal(s.next.badge, 'Your team'); assert.equal(inText(s.next, now), 'in 3 days');
});

test('a gap of about a day is kept between emails', () => {
  const s = state(125, [120]); // email 2 was due, but email 1 went out 120h ago; email 2 is overdue by 77h > stale, so skipped; 3 is due now
  assert.ok(s.steps[1].state === 'skipped' || s.next.n === 2);
  const t = state(49, [2]); // email 2 due at 48h, but email 1 was only 2h ago... gap pushes it out
  assert.equal(t.next.n, 2); assert.equal(t.next.due, false);
});

test('old leads are not flooded: overdue steps are skipped, the one still fresh goes next', () => {
  const s = state(340, [339]); // 14 days old, only email 1 sent
  assert.deepEqual(s.steps.map(x => x.state), ['sent', 'skipped', 'skipped', 'skipped', 'next']);
  assert.equal(s.next.n, 5); assert.ok(STALE_AFTER_HOURS >= 24);
  assert.equal(state(1000, []).status, 'too-old');
  assert.equal(state(600, [599, 480, 400, 300, 250]).status, 'done');
});

test('series stops: paid, unsubscribed, not eligible; off means paused', () => {
  assert.equal(state(60, [59], { paid: true }).status, 'joined');
  assert.equal(state(60, [59], { unsubscribed: true }).status, 'unsubscribed');
  assert.equal(state(60, [59], { qualified: false }).status, 'not-eligible');
  assert.equal(state(60, [59], {}, false).status, 'paused');
  assert.equal(state(60, [59], { paid: true }).next, null);
});

test('unsubscribe token is per lead and cannot be forged', () => {
  const env = { EVENT_LINK_SECRET: 's3cret' };
  const t = leadUnsubToken(env, 12);
  assert.equal(verifyLeadUnsubToken(env, 12, t), true);
  assert.equal(verifyLeadUnsubToken(env, 13, t), false);
  assert.equal(verifyLeadUnsubToken(env, 12, t + 'x'), false);
  assert.equal(verifyLeadUnsubToken({}, 12, t), false);
});

test('the five emails are editable templates that keep the checkout link', () => {
  for (const s of SERIES) {
    const t = TEMPLATES[s.key];
    assert.ok(t, s.key);
    assert.deepEqual(cleanTemplate(s.key, t.defaults), { subject: t.defaults.subject, text: t.defaults.text });
    assert.match(t.defaults.text, /\{\{link\}\}/);
    assert.ok(!/\bultimate\b/i.test(t.defaults.text.replace(/ultimate frisbee/gi, '')));
  }
});

const fake = answers => { const log = []; const f = async (strings, ...vals) => { const q = strings.join('?'); log.push({ q, vals }); for (const [re, rows] of answers) if (re.test(q)) return typeof rows === 'function' ? rows(vals) : rows; return []; }; f.log = log; return f; };
const env = { AGENTMAIL_API_KEY_MAC: 'k', SITE_URL: 'https://club.test', VERCEL_ENV: 'production', EVENT_LINK_SECRET: 's' };
const mailer = () => { const sent = []; return { sent, f: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } }; };
const lead = { id: 9, full_name: 'Marcus Hill', email: 'marcus@mac-club.dev', request_id: 'aaaaaaaa-0000-4000-8000-000000000000', created_at: ago(3), qualified: true, sent: [] };

test('every email carries a working unsubscribe link and the club address', async () => {
  const m = await buildSeriesEmail(fake([]), SERIES[0], { id: 9, name: 'Marcus Hill', requestId: lead.request_id }, env);
  assert.match(m.text, /Stop these emails: https:\/\/club\.test\/api\/events\?action=lead-unsubscribe&m=9&t=/);
  assert.match(m.html, /Stop these emails/); assert.match(m.text, /Mansfield, TX 76063/);
  assert.match(m.text, /api\/pay\?r=aaaaaaaa/);
});

test('runner: does nothing when switched off or not on the live site', async () => {
  const mm = mailer();
  assert.equal(await runLeadSeries(fake([[/FROM lead_series_settings/, [{ enabled: false }]]]), env, mm.f, now), 0);
  assert.equal(await runLeadSeries(fake([[/FROM lead_series_settings/, [{ enabled: true }]]]), { ...env, VERCEL_ENV: 'preview' }, mm.f, now), 0);
  assert.equal(mm.sent.length, 0);
});

test('runner: sends the due email once, claims it first, and records it', async () => {
  const mm = mailer();
  const sql = fake([[/FROM lead_series_settings/, [{ enabled: true }]], [/FROM roster_signups r/, [lead]], [/INSERT INTO lead_emails/, [{ id: 77 }]], [/SELECT subject, body_text/, []]]);
  assert.equal(await runLeadSeries(sql, env, mm.f, now), 1);
  assert.deepEqual(mm.sent[0].to, ['marcus@mac-club.dev']);
  assert.ok(sql.log.some(l => /INSERT INTO lead_emails/.test(l.q) && l.vals.includes(1)));
  assert.ok(sql.log.some(l => /UPDATE lead_emails SET status/.test(l.q) && l.vals.includes('sent')));
});

test('runner: a lost claim (another run got it) sends nothing; a lead not yet due is left alone', async () => {
  const mm = mailer();
  const lost = fake([[/FROM lead_series_settings/, [{ enabled: true }]], [/FROM roster_signups r/, [lead]], [/INSERT INTO lead_emails/, []]]);
  assert.equal(await runLeadSeries(lost, env, mm.f, now), 0);
  const early = fake([[/FROM lead_series_settings/, [{ enabled: true }]], [/FROM roster_signups r/, [{ ...lead, created_at: ago(0.2) }]]]);
  assert.equal(await runLeadSeries(early, env, mm.f, now), 0);
  assert.equal(mm.sent.length, 0);
});

test('runner: a failed send is logged as failed, not counted', async () => {
  const sql = fake([[/FROM lead_series_settings/, [{ enabled: true }]], [/FROM roster_signups r/, [lead]], [/INSERT INTO lead_emails/, [{ id: 5 }]]]);
  assert.equal(await runLeadSeries(sql, env, async () => ({ ok: false, status: 500 }), now), 0);
  assert.ok(sql.log.some(l => /UPDATE lead_emails SET status/.test(l.q) && l.vals.includes('failed')));
});

test('wiring: migration, routes, cron, admin Funnel view', () => {
  const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const mig = read('scripts/setup-services.mjs');
  for (const s of ['ADD COLUMN IF NOT EXISTS series_step', 'lead_emails_series_unique', 'series_unsubscribed_at', 'CREATE TABLE IF NOT EXISTS lead_series_settings']) assert.ok(mig.includes(s), s);
  const adm = read('lib/admin-api.mjs');
  assert.match(adm, /'admin-lead-funnel': \['GET', leadFunnel\]/); assert.match(adm, /'admin-lead-series-toggle': \['POST', leadSeriesToggle\]/);
  const ev = read('lib/events-api.mjs');
  assert.match(ev, /'lead-unsubscribe': \['GET', leadUnsubPage\]/); assert.match(ev, /'lead-unsubscribe-set': \['POST', leadUnsubSet\]/); assert.match(ev, /runLeadSeries\(sqlc\(\)\)/);
  const html = read('admin.html');
  assert.ok(html.includes('id="v-funnel"') && html.includes('data-v="funnel"') && html.includes("'funnel'") && html.includes('function badgeCells'));
});

test('start gate: turning it on today starts tomorrow, and each lead keeps the clock from their signup day', () => {
  const start = startOfTomorrowCT(now);
  assert.equal(start.toISOString(), '2026-12-15T06:00:00.000Z'); // midnight Dec 15 in Texas (CST)
  assert.equal(startOfTomorrowCT(new Date('2026-07-01T20:00:00Z')).toISOString(), '2026-07-02T05:00:00.000Z'); // CDT
  // signed up 4 days ago, email 1 sent by hand: email 2 (day 2) is overdue so it goes first thing tomorrow; the rest keep their signup days
  const s = seriesState({ lead: { created: ago(96), paid: false, unsubscribed: false, qualified: true }, sent: [{ n: 1, sentAt: ago(90) }], now, enabled: false, startAt: start });
  assert.equal(s.steps[1].in, 'tomorrow'); assert.equal(s.next.n, 2);
  assert.deepEqual(s.steps.slice(2).map(x => x.days), [2, 5, 10]); // email 3 would be due day 5 (tomorrow) but keeps a day after email 2; days 9 and 14 from signup
  assert.equal(s.steps[2].in, 'in 2 days'); assert.equal(s.steps[4].in, 'in 10 days');
  assert.equal(s.steps[0].in, ''); // sent steps carry no countdown
});

test('start gate: nothing is due before the start; an email sent by hand counts as email 1', () => {
  const start = startOfTomorrowCT(now);
  const s = seriesState({ lead: { created: ago(0.2), paid: false, unsubscribed: false, qualified: true }, now, enabled: true, startAt: start });
  assert.equal(s.next.due, false); assert.equal(s.next.days, 1);
  const w = withLegacyFirst([], ago(30));
  assert.deepEqual(w.map(x => x.n), [1]); assert.deepEqual(withLegacyFirst([{ n: 1, sentAt: ago(5) }], ago(30)).length, 1);
});

test('runner: waits until the start time after being switched on', async () => {
  const mm = mailer();
  const sql = fake([[/FROM lead_series_settings/, [{ enabled: true, starts_at: '2026-12-15T06:00:00Z' }]], [/FROM roster_signups r/, [lead]], [/INSERT INTO lead_emails/, [{ id: 7 }]]]);
  assert.equal(await runLeadSeries(sql, env, mm.f, now), 0);
  assert.equal(await runLeadSeries(sql, env, mm.f, new Date('2026-12-15T13:00:00Z')), 1);
});
