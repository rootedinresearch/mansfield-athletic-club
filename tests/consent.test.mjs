import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { cleanConsentEvent, sourceGroup, summarizeConsent, toCsv, CSV_COLUMNS } from '../lib/consent-api.mjs';

const SCRIPT = fs.readFileSync(new URL('../assets/consent.js', import.meta.url), 'utf8');

// Runs assets/consent.js in a fake browser and returns what it did.
function visit({ stored, gpc, referrer = '', search = '', path = '/', mobile = false, sessionUtm = '' } = {}) {
  const store = new Map(stored ? [['mac-analytics-consent', stored]] : []);
  const scripts = [], fetches = [], appended = [], fbqCalls = [];
  const clicks = [];
  const bar = { className: '', attrs: {}, removed: false, offsetHeight: 90,
    setAttribute(k, v) { this.attrs[k] = v; }, set innerHTML(h) { this.html = h; },
    addEventListener(t, fn) { if (t === 'click') clicks.push(fn); }, remove() { this.removed = true; } };
  const document = {
    readyState: 'complete', referrer,
    createElement: (tag) => tag === 'div' ? bar : { tag, set textContent(v) { this.text = v; } },
    head: { appendChild: (el) => { if (el.src) scripts.push(el.src); appended.push(el); } },
    body: { appendChild: (el) => appended.push(el) },
    documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; }, removeProperty(k) { delete this.props[k]; } } },
    addEventListener() {},
  };
  // In a browser `window` is the global object, so bare gtag/fbq/dataLayer resolve through it. Mirror that.
  const ctx = { document, navigator: { globalPrivacyControl: gpc }, URL, URLSearchParams, String, Date, Promise,
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: mobile }),
    location: { host: 'mansfield-athletic-club.vercel.app', pathname: path, search },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    sessionStorage: { getItem: (k) => (k === 'mac_utm_source' ? sessionUtm || null : null) },
    fetch: (url, opts) => { fetches.push({ url, opts, body: JSON.parse(opts.body) }); return Promise.resolve({}); } };
  const win = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SCRIPT, ctx);
  const click = (c) => clicks.forEach(fn => fn({ target: { getAttribute: () => c } }));
  return { ctx, win, bar, scripts, fetches, store, click, bannerShown: appended.includes(bar) };
}
const ga = (s) => s.filter(x => x.includes('googletagmanager.com'));
const meta = (s) => s.filter(x => x.includes('connect.facebook.net'));

test('new visitor sees the banner and nothing third-party loads before a choice', () => {
  const v = visit();
  assert.equal(v.bannerShown, true);
  assert.deepEqual(v.scripts, []);
  assert.equal(v.win.gtag, undefined); assert.equal(v.win.fbq, undefined);
  assert.equal(v.store.get('mac-analytics-consent'), undefined);
});

test('Accept loads GA4 and the Meta pixel exactly once, and removes the banner', () => {
  const v = visit();
  v.click('granted'); v.click('granted');
  assert.equal(ga(v.scripts).length, 1); assert.equal(meta(v.scripts).length, 1);
  assert.match(ga(v.scripts)[0], /G-4NXZP3DL0R/);
  assert.equal(v.store.get('mac-analytics-consent'), 'granted');
  assert.equal(v.bar.removed, true);
  assert.equal(typeof v.win.fbq, 'function');
});

test('Reject loads neither tracker and remembers the choice', () => {
  const v = visit();
  v.click('denied');
  assert.deepEqual(v.scripts, []);
  assert.equal(v.win.gtag, undefined); assert.equal(v.win.fbq, undefined);
  assert.equal(v.store.get('mac-analytics-consent'), 'denied');
});

test('choice persists on return: no banner, no count, trackers only if granted', () => {
  const back = visit({ stored: 'granted' });
  assert.equal(back.bannerShown, false); assert.equal(back.fetches.length, 0);
  assert.equal(ga(back.scripts).length, 1); assert.equal(meta(back.scripts).length, 1);
  const no = visit({ stored: 'denied' });
  assert.equal(no.bannerShown, false); assert.equal(no.fetches.length, 0); assert.deepEqual(no.scripts, []);
});

test('Global Privacy Control: no banner, no trackers, no count', () => {
  const v = visit({ gpc: true });
  assert.equal(v.bannerShown, false); assert.deepEqual(v.scripts, []); assert.equal(v.fetches.length, 0);
});

test('each event is counted once per banner view', () => {
  const v = visit({ path: '/join', search: '?utm_source=facebook', mobile: true });
  assert.deepEqual(v.fetches.map(f => f.body.event), ['banner_shown']);
  v.click('granted'); v.click('granted'); v.click('denied');
  assert.deepEqual(v.fetches.map(f => f.body.event), ['banner_shown', 'consent_accept']);
  const r = visit(); r.click('denied'); r.click('denied');
  assert.deepEqual(r.fetches.map(f => f.body.event), ['banner_shown', 'consent_reject']);
});

test('banner_shown is counted on landing views only, not when clicking around the site', () => {
  assert.equal(visit({ referrer: '' }).fetches.length, 1);
  assert.equal(visit({ referrer: 'https://l.facebook.com/' }).fetches.length, 1);
  const inner = visit({ referrer: 'https://mansfield-athletic-club.vercel.app/' });
  assert.equal(inner.fetches.length, 0);
  inner.click('granted');
  assert.deepEqual(inner.fetches.map(f => f.body.event), ['consent_accept']);
});

test('the count request carries only event, path, device and utm_source, and no cookies or storage', () => {
  const v = visit({ path: '/join', search: '?utm_source=facebook&email=a@b.com&fbclid=xyz', mobile: true });
  const f = v.fetches[0];
  assert.deepEqual(Object.keys(f.body).sort(), ['device', 'event', 'path', 'source']);
  assert.deepEqual(f.body, { event: 'banner_shown', path: '/join', device: 'mobile', source: 'facebook' });
  assert.equal(f.opts.credentials, 'omit');
  assert.equal(f.url, '/api/account?action=consent-event');
  assert.equal(v.store.size, 0, 'nothing is written to the device before a choice');
  // falls back to the source the site already saved for lead attribution
  assert.equal(visit({ sessionUtm: 'facebook' }).fetches[0].body.source, 'facebook');
});

test('mobile: banner is compact and the sticky CTA is lifted above it', () => {
  assert.match(SCRIPT, /@media \(max-width:767px\)/);
  assert.match(SCRIPT, /#stickyCta\{bottom:var\(--consent-h,0px\)!important\}/);
  const v = visit({ mobile: true });
  assert.equal(v.ctx.document.documentElement.style.props['--consent-h'], '90px');
  v.click('denied');
  assert.equal(v.ctx.document.documentElement.style.props['--consent-h'], undefined);
});

test('no page loads GA4 or Meta directly: only consent.js may', () => {
  for (const f of fs.readdirSync(new URL('..', import.meta.url)).filter(n => n.endsWith('.html'))) {
    const h = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.ok(!/googletagmanager\.com|connect\.facebook\.net|fbevents\.js|gtag\/js/.test(h), f + ' loads a tracker directly');
  }
});

test('server keeps only the four allowed fields and rejects unknown events', () => {
  assert.deepEqual(cleanConsentEvent({ event: 'consent_accept', path: '/Join.html?x=1', device: 'mobile', source: ' Facebook ', email: 'a@b.com', ip: '1.2.3.4' }),
    { event: 'consent_accept', path: '/join', device: 'mobile', source: 'paid_social' });
  assert.equal(cleanConsentEvent({ event: 'page_view' }), null);
  assert.equal(cleanConsentEvent(null), null);
  assert.equal(cleanConsentEvent({ event: 'banner_shown', path: '/random-' + 'x'.repeat(50) }).path, 'other');
  assert.equal(cleanConsentEvent({ event: 'banner_shown' }).device, 'desktop');
  assert.equal(sourceGroup(''), 'none'); assert.equal(sourceGroup('referral'), 'other'); assert.equal(sourceGroup('IG'), 'paid_social');
});

test('accept rate = accepts / banner_shown; reject rate = rejects / banner_shown; no-choice = the rest', () => {
  const rows = [
    { day: '2026-12-15', path: '/', source: 'paid_social', event: 'banner_shown', n: 8 },
    { day: '2026-12-15', path: '/', source: 'paid_social', event: 'consent_accept', n: 2 },
    { day: '2026-12-15', path: '/', source: 'paid_social', event: 'consent_reject', n: 1 },
    { day: '2026-12-15', path: '/join', source: 'none', event: 'banner_shown', n: 2 },
    { day: '2026-12-15', path: '/join', source: 'none', event: 'consent_accept', n: 2 },
  ];
  const out = summarizeConsent(rows);
  const get = (page, segment) => out.find(r => r.page === page && r.segment === segment);
  assert.deepEqual(get('ALL', 'ALL'), { date: '2026-12-15', page: 'ALL', segment: 'ALL', banner_shown: 10, accepts: 4, rejects: 1, accept_rate_pct: 40, reject_rate_pct: 10, no_choice_rate_pct: 50 });
  assert.equal(get('ALL', 'paid_social').accept_rate_pct, 25);
  assert.equal(get('/', 'paid_social').no_choice_rate_pct, 62.5);
  assert.equal(get('/join', 'other').accept_rate_pct, 100);
  assert.equal(get('/join', 'other').no_choice_rate_pct, 0);
  assert.equal(summarizeConsent([{ day: 'd', path: '/', source: 'none', event: 'consent_accept', n: 1 }])[0].accept_rate_pct, null);
  const csv = toCsv(out).split('\n');
  assert.equal(csv[0], CSV_COLUMNS.join(','));
  assert.equal(csv[1], '2026-12-15,ALL,ALL,10,4,1,40,10,50');
});
