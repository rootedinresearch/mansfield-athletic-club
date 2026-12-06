import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createCheckout, lookupPromotion, OfferError } from '../lib/stripe-checkout.mjs';
import { checkPromo, resolveOffer } from '../lib/promo-api.mjs';
import { createSignupHandler } from '../lib/signup-handler.mjs';

const env = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x' };
const FOUNDING_ENV = { ...env, STRIPE_FOUNDING_COUPON_ID: 'FOUND20' };
const MEMBERSHIP = 799, CAPTAIN = 700;

// A Stripe stand-in that enforces the rule verified against Stripe test mode: ONE discount per Checkout Session
// ("Array discounts exceeded maximum 1 allowed elements"). It also prices the first invoice so tests assert what is paid.
function stripeFake({ promoCoupon = { percent_off: 100, applies_to: null }, rejectDiscounts = false, founding = { max: 20, used: 0 } } = {}) {
  const sessions = [], coupons = {}, promos = {};
  const basePromo = { promo_lineup: ['prod_base'], promo_fallback: ['prod_base'] };
  const fn = async (url, opts = {}) => {
    const u = new URL(url); const path = u.pathname.replace('/v1/', ''); const method = opts.method || 'GET';
    const ok = body => ({ ok: true, json: async () => body });
    const no = message => ({ ok: false, json: async () => ({ error: { code: 'invalid_request_error', message: message || 'nope' } }) });
    const form = () => new URLSearchParams(opts.body || '');
    if (path === 'prices' && method === 'GET') return ok({ data: [{ id: 'price_cap', active: true, currency: 'usd', unit_amount: CAPTAIN, recurring: { interval: 'month' }, product: 'prod_cap' }] });
    if (path === 'prices/price_x') return ok({ id: 'price_x', product: 'prod_base' });
    if (path === 'promotion_codes' && method === 'GET') {
      const code = u.searchParams.get('code');
      if (code === 'FREE1') return ok({ data: [{ id: 'promo_1', code: 'FREE1', active: true, max_redemptions: null, times_redeemed: 0, coupon: 'co_1' }] });
      return ok({ data: promos[code] ? [promos[code]] : [] });
    }
    if (path === 'promotion_codes' && method === 'POST') {
      const f = form(); const rec = { id: `promo_${f.get('code')}`, code: f.get('code'), active: true, coupon: f.get('promotion[coupon]') || f.get('coupon'), max: f.get('max_redemptions'), firstTime: f.get('restrictions[first_time_transaction]') };
      promos[rec.code] = rec; return ok(rec);
    }
    if (path === 'coupons/co_1') return ok({ valid: true, percent_off: promoCoupon.percent_off, applies_to: promoCoupon.applies_to ? { products: promoCoupon.applies_to } : undefined });
    if (path === 'coupons/FOUND20') return ok({ valid: true, percent_off: 100, duration: 'once', max_redemptions: founding.max, times_redeemed: founding.used, applies_to: { products: ['prod_base'] } });
    if (path.startsWith('coupons/') && method === 'GET') return coupons[path.slice(8)] ? ok(coupons[path.slice(8)]) : no('missing');
    if (path === 'coupons' && method === 'POST') {
      const f = form(); const products = [0, 1].map(i => f.get(`applies_to[products][${i}]`)).filter(Boolean);
      const c = { id: f.get('id'), valid: true, percent_off: Number(f.get('percent_off')), duration: f.get('duration'), max_redemptions: f.get('max_redemptions') ? Number(f.get('max_redemptions')) : null, times_redeemed: 0, applies_to: { products } };
      coupons[c.id] = c; return ok(c);
    }
    if (path === 'checkout/sessions' && method === 'POST') {
      const p = form(); const slots = new Set([...p.keys()].map(k => k.match(/^discounts\[(\d+)\]/)?.[1]).filter(Boolean));
      if (slots.size > 1) return no('Array discounts exceeded maximum 1 allowed elements.');
      if (slots.size && rejectDiscounts) return no('This promotion code cannot be applied.');
      sessions.push(p); return ok({ id: `cs_${sessions.length}`, url: 'https://checkout/x' });
    }
    return no();
  };
  const discountOf = p => {
    const promo = p.get('discounts[0][promotion_code]'), coupon = p.get('discounts[0][coupon]');
    if (promo === 'promo_1') return { pct: promoCoupon.percent_off, products: promoCoupon.applies_to };
    if (basePromo[promo]) return { pct: 100, products: basePromo[promo] };
    const c = promo ? coupons[promos[promo.replace(/^promo_/, '')]?.coupon] : coupons[coupon];
    return c ? { pct: c.percent_off, products: c.applies_to.products } : null;
  };
  // First invoice: what is due today, and the full monthly price after the free month.
  fn.invoice = p => {
    const lines = [['prod_base', MEMBERSHIP]]; if (p.get('line_items[1][price]')) lines.push(['prod_cap', CAPTAIN]);
    const d = discountOf(p);
    const today = lines.reduce((n, [prod, amt]) => n + (d && (!d.products || d.products.includes(prod)) ? amt * (100 - d.pct) / 100 : amt), 0);
    return { today, then: lines.reduce((n, l) => n + l[1], 0), discounts: [...p.keys()].filter(k => /^discounts\[/.test(k)).length / 1 };
  };
  Object.assign(fn, { sessions, coupons, promos }); return fn;
}
const sign = { signup: { id: 1, email: 'a@b.co' }, origin: 'https://x' };
const referral = { code: 'MAC-K7P2QX', promotionId: 'promo_lineup', fallbackId: 'promo_fallback', perMember: 10 };

test('Monthly + Club Captain + a free code: ONE discount covers both items, $0.00 today, then $14.99/month', async () => {
  const f = stripeFake();
  const promo = await lookupPromotion('FREE1', env, f);
  assert.deepEqual({ id: promo.id, free: promo.free, coversCaptain: promo.coversCaptain }, { id: 'promo_1', free: true, coversCaptain: true });
  const r = await createCheckout({ ...sign, clubCaptain: true, promo }, env, f);
  assert.equal(r.promo, true);
  const p = f.sessions[0];
  assert.equal(f.sessions.length, 1);
  assert.equal(p.get('line_items[0][price]'), 'price_x'); assert.equal(p.get('line_items[1][price]'), 'price_cap');
  assert.equal(p.get('discounts[0][promotion_code]'), 'promo_1'); assert.equal(p.get('discounts[1][coupon]'), null); assert.equal(p.get('discounts[1][promotion_code]'), null);
  assert.equal(p.get('allow_promotion_codes'), null);
  assert.deepEqual({ today: f.invoice(p).today, then: f.invoice(p).then }, { today: 0, then: 1499 });
});

test('Monthly without Captain keeps working: $7.99 membership, promo covers it, $0.00 today, then $7.99; Stripe promo box stays hidden', async () => {
  const f = stripeFake();
  await createCheckout({ ...sign, promo: await lookupPromotion('FREE1', env, f) }, env, f);
  const p = f.sessions[0];
  assert.equal(p.get('line_items[1][price]'), null); assert.equal(p.get('allow_promotion_codes'), null);
  assert.equal(p.get('discounts[0][promotion_code]'), 'promo_1'); assert.equal(f.invoice(p).discounts, 1);
  assert.deepEqual({ today: f.invoice(p).today, then: f.invoice(p).then }, { today: 0, then: 799 });
});

test('a code whose coupon covers only the membership is refused with Captain (clear error, no full-price session); a partial promo is just passed through', async () => {
  let f = stripeFake({ promoCoupon: { percent_off: 100, applies_to: ['prod_base'] } });
  const memberOnly = await lookupPromotion('FREE1', env, f);
  assert.equal(memberOnly.free, true); assert.equal(memberOnly.coversCaptain, false);
  await assert.rejects(createCheckout({ ...sign, clubCaptain: true, promo: memberOnly }, env, f), e => e instanceof OfferError && /membership only/.test(e.message));
  assert.equal(f.sessions.length, 0);
  assert.equal((await createCheckout({ ...sign, promo: memberOnly }, env, f)).promo, true); // without Captain the same code is fine
  f = stripeFake({ promoCoupon: { percent_off: 25, applies_to: null } });
  const partial = await lookupPromotion('FREE1', env, f); assert.equal(partial.free, false);
  await createCheckout({ ...sign, clubCaptain: true, promo: partial }, env, f);
  assert.equal(f.sessions[0].get('discounts[0][promotion_code]'), 'promo_1'); assert.equal(f.invoice(f.sessions[0]).discounts, 1);
});

test('referral code: without Captain uses the member code ($0 today, $7.99 then); with Captain uses a variant covering both ($0 today, $14.99 then)', async () => {
  let f = stripeFake();
  const plain = await createCheckout({ ...sign, referral }, env, f);
  assert.equal(plain.referral, true);
  assert.equal(f.sessions[0].get('discounts[0][promotion_code]'), 'promo_lineup'); assert.equal(f.sessions[0].get('metadata[referral_code]'), 'MAC-K7P2QX');
  assert.deepEqual({ today: f.invoice(f.sessions[0]).today, then: f.invoice(f.sessions[0]).then }, { today: 0, then: 799 });
  f = stripeFake();
  const both = await createCheckout({ ...sign, clubCaptain: true, referral }, env, f);
  assert.equal(both.referral, true); assert.equal(f.sessions.length, 1);
  const p = f.sessions[0];
  assert.equal(p.get('discounts[0][promotion_code]'), 'promo_MAC-K7P2QX-CF'); assert.equal(p.get('allow_promotion_codes'), null); // no Starting Lineup configured: uncapped referral coupon
  assert.deepEqual({ today: f.invoice(p).today, then: f.invoice(p).then, discounts: f.invoice(p).discounts }, { today: 0, then: 1499, discounts: 1 });
  const variant = f.promos['MAC-K7P2QX-CF'];
  assert.equal(variant.max, '10'); assert.equal(variant.firstTime, 'true'); // same limits as the member's own code
  assert.deepEqual(f.coupons.mac_referral_free_month_both_v1.applies_to.products, ['prod_base', 'prod_cap']);
  await createCheckout({ ...sign, clubCaptain: true, referral }, env, f); // second friend reuses the same variant and coupon
  assert.equal(Object.keys(f.promos).length, 1); assert.equal(Object.keys(f.coupons).length, 1);
  // Starting Lineup open: the Captain referral counts toward its 20 (-C on the founding coupon), still max 10 per member
  f = stripeFake({ founding: { max: 20, used: 5 } });
  await createCheckout({ ...sign, clubCaptain: true, referral }, FOUNDING_ENV, f);
  const q = f.sessions[0];
  assert.equal(q.get('discounts[0][promotion_code]'), 'promo_MAC-K7P2QX-C');
  assert.deepEqual({ today: f.invoice(q).today, then: f.invoice(q).then }, { today: 0, then: 1499 });
  assert.equal(f.promos['MAC-K7P2QX-C'].max, '10'); assert.equal(f.coupons.mac_founding_free_month_both_v1.max_redemptions, 20);
  // Starting Lineup full: the member's 10 are still honored through the uncapped referral coupon
  f = stripeFake({ founding: { max: 20, used: 20 } });
  await createCheckout({ ...sign, clubCaptain: true, referral }, FOUNDING_ENV, f);
  assert.equal(f.sessions[0].get('discounts[0][promotion_code]'), 'promo_MAC-K7P2QX-CF');
  assert.equal(f.invoice(f.sessions[0]).today, 0);
});

test('a promised discount Stripe will not apply is an error, never a silent full-price (or founding) checkout', async () => {
  for (const clubCaptain of [false, true]) {
    let f = stripeFake({ rejectDiscounts: true });
    await assert.rejects(createCheckout({ ...sign, clubCaptain, promo: await lookupPromotion('FREE1', env, f) }, FOUNDING_ENV, f), e => e instanceof OfferError && e.offer === true && /FREE1/.test(e.message));
    assert.equal(f.sessions.length, 0);
    f = stripeFake({ rejectDiscounts: true });
    await assert.rejects(createCheckout({ ...sign, clubCaptain, referral }, FOUNDING_ENV, f), e => e instanceof OfferError && /MAC-K7P2QX/.test(e.message));
    assert.equal(f.sessions.length, 0);
  }
});

test('automatic founding offer (no code): with Captain it is one combined coupon sharing the same 20 spots', async () => {
  let f = stripeFake();
  const r = await createCheckout({ ...sign, clubCaptain: true }, FOUNDING_ENV, f);
  assert.equal(r.foundingFreeMonth, true);
  const p = f.sessions[0];
  assert.equal(f.invoice(p).discounts, 1); assert.equal(p.get('allow_promotion_codes'), null);
  assert.deepEqual({ today: f.invoice(p).today, then: f.invoice(p).then }, { today: 0, then: 1499 });
  assert.equal(f.coupons.mac_founding_free_month_both_v1.max_redemptions, 20);
  f = stripeFake({ founding: { max: 20, used: 20 } }); // all 20 used: normal price, nothing promised
  const full = await createCheckout({ ...sign, clubCaptain: true }, FOUNDING_ENV, f);
  assert.equal(full.foundingFreeMonth, false); assert.equal(f.invoice(f.sessions[0]).today, 1499); assert.equal(f.invoice(f.sessions[0]).discounts, 0);
  f = stripeFake({ founding: { max: 20, used: 19 } }); f.coupons.mac_founding_free_month_both_v1 = { id: 'mac_founding_free_month_both_v1', valid: true, percent_off: 100, times_redeemed: 1, applies_to: { products: ['prod_base', 'prod_cap'] } };
  assert.equal((await createCheckout({ ...sign, clubCaptain: true }, FOUNDING_ENV, f)).foundingFreeMonth, false); // 19 + 1 = 20 spots gone
});

test('Annual never carries a code or a discount; the offer error never applies to annual', async () => {
  const f = stripeFake();
  const annualEnv = { ...env, STRIPE_PRICE_ID_ANNUAL: 'price_a' };
  await createCheckout({ ...sign, billingPeriod: 'annual', promo: { id: 'promo_1', code: 'FREE1', free: true }, referral }, annualEnv, f).catch(() => {});
  assert.ok(!f.sessions.some(p => p.get('discounts[0][promotion_code]') || p.get('discounts[0][coupon]')));
  const sql = async () => [];
  assert.deepEqual(await resolveOffer(sql, 5, 'FREE1', 'annual', { lookup: async () => null, referralLookup: async () => null }), { referral: null, promo: null });
});

test('invalid or used-up codes: promo-check says invalid, and checkout setup stops with an error instead of ignoring the code', async () => {
  assert.deepEqual(await checkPromo(async () => [], 'MAC-K7P2QX'), { valid: false });
  assert.deepEqual(await checkPromo(async () => [{ x: 1 }], 'NOPE', async () => null), { valid: false });
  const none = { lookup: async () => null, referralLookup: async () => null };
  await assert.rejects(resolveOffer(null, 5, 'NOPE', 'monthly', none), e => e instanceof OfferError && /NOPE/.test(e.message));
  await assert.rejects(resolveOffer(null, 5, 'mac-k7p2qx', 'monthly', none), e => e instanceof OfferError && /MAC-K7P2QX/.test(e.message));
  await assert.rejects(resolveOffer(null, 5, 'MAC-K7P2QX', 'monthly', { ...none, referralLookup: async () => ({ ...referral, code: 'MAC-ZZZZZZ' }) }), OfferError);
  assert.deepEqual(await resolveOffer(null, 5, '', 'monthly', { ...none, referralLookup: async () => referral }), { referral, promo: null });
  const good = await resolveOffer(null, 5, 'FREE1', 'monthly', { lookup: async c => ({ id: 'promo_1', code: c, free: true }), referralLookup: async () => null });
  assert.equal(good.promo.id, 'promo_1');
  const withRef = await resolveOffer(null, 5, 'mac-k7p2qx', 'monthly', { ...none, referralLookup: async () => referral });
  assert.equal(withRef.referral.code, 'MAC-K7P2QX'); assert.equal(withRef.promo, null);
});

test('promo-check reports whether a free code covers Club Captain', async () => {
  const sql = async () => [{ '?column?': 1 }];
  assert.deepEqual(await checkPromo(sql, 'mac-k7p2qx'), { valid: true, kind: 'referral', code: 'MAC-K7P2QX', free: true, coversCaptain: true });
  assert.equal((await checkPromo(sql, 'A', async c => ({ code: c, free: true, coversCaptain: false, percentOff: 100, amountOff: null }))).coversCaptain, false);
  assert.equal((await checkPromo(sql, 'A', async c => ({ code: c, free: false, coversCaptain: false, percentOff: 25, amountOff: null }))).coversCaptain, true);
});

test('signup: an offer Stripe will not honor returns an error to /join (422), not a checkout link or a soft retry message', async () => {
  const payload = { elapsedMs: 20000, name: 'A B', phone: '', email: 'a@b.co', competitions: '', pageUrl: 'https://x/join', termsAccepted: true, promoCode: 'FREE1', clubCaptain: true, billingPeriod: 'monthly',
    quiz: { gender: 'male', age: '30s', local: 'yes', athlete: 'yes', mile: 'yes', commit: 'yes', afford: 'yes' } };
  const h = createSignupHandler(async () => ({ id: 9, inserted: true }), { checkoutEnabled: () => true, startCheckout: async () => { throw new OfferError('We could not apply code FREE1 to your checkout.'); } });
  const res = await h(new Request('https://x/api/signup', { method: 'POST', headers: { origin: 'https://x' }, body: JSON.stringify({ ...payload, requestId: randomUUID() }) }));
  const body = await res.json();
  assert.equal(res.status, 422); assert.equal(body.status, 'error'); assert.equal(body.code, 'offer_failed'); assert.match(body.message, /FREE1/);
  assert.equal(body.checkoutUrl, undefined); assert.equal(body.receipt, '9');
});

test('join page: Annual says plainly the code is NOT applied, why, and how to fix it; switching back to Monthly restores the code, tag and total without re-entry', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  const code = html.slice(html.indexOf('const promoState = {'), html.indexOf('async function applyPromo'));
  const el = () => ({ textContent: '', hidden: false, open: false, style: {}, value: '', classList: { set: {}, get on() { return Object.keys(this.set).filter(k => this.set[k]).join(' '); }, toggle(c, on) { this.set[c] = Boolean(on); } } });
  const els = { firstMonthTag: el(), priceSummary: el(), promoMsg: el(), promoBox: Object.assign(el(), { querySelector: () => els.promoSummary }), promoSummary: el(), promoFix: el(), promoNote: el(), promoClear: el(), promoInput: el(), refBanner: el(), clubCaptain: { checked: false } };
  let period = 'monthly';
  const ctx = vm.createContext({ document: { getElementById: id => els[id], querySelector: () => ({ value: period }) }, sessionStorage: { removeItem() {} } });
  vm.runInContext(code, ctx);
  const apply = (extra = '') => vm.runInContext(`Object.assign(promoState, { applied: true, code: 'MAC-5YZAHJ', free: true, coversCaptain: true${extra} }); updatePricing();`, ctx);
  const sum = () => els.priceSummary.textContent, msg = () => els.promoMsg.textContent;
  apply(); els.clubCaptain.checked = true; vm.runInContext('updatePricing()', ctx);
  assert.equal(els.firstMonthTag.hidden, false); assert.equal(els.promoBox.open, true); assert.equal(els.promoBox.classList.on, 'promo-on');
  assert.match(msg(), /Applied: first month free, Club Captain included/);
  assert.equal(sum(), 'Code MAC-5YZAHJ applied. Due today: $0.00 (Club Captain free this month too). Then $14.99/month starting next month.');
  period = 'annual'; vm.runInContext('updatePricing()', ctx);
  assert.equal(els.firstMonthTag.hidden, true); assert.doesNotMatch(sum() + msg(), /applied\.|first month free|Club Captain included/);
  assert.equal(els.promoBox.classList.on, 'promo-off'); assert.equal(els.promoSummary.textContent, 'Promo code NOT applied');
  assert.match(msg(), /^NOT APPLIED\. MAC-5YZAHJ is saved, but promo codes only work on the Monthly plan, and you have Annual selected\./);
  assert.equal(sum(), 'As it stands, you pay $163.99 today with no discount. To use MAC-5YZAHJ, switch to Monthly.');
  assert.equal(els.promoFix.hidden, false); assert.equal(els.promoNote.hidden, true); assert.match(els.promoFix.textContent, /Switch to Monthly/);
  period = 'monthly'; vm.runInContext('updatePricing()', ctx);
  assert.equal(els.firstMonthTag.hidden, false); assert.match(msg(), /first month free, Club Captain included/); assert.match(sum(), /Due today: \$0\.00/);
  els.clubCaptain.checked = false; vm.runInContext('updatePricing()', ctx);
  assert.equal(sum(), 'Code MAC-5YZAHJ applied. Due today: $0.00. Then $7.99/month starting next month.'); assert.doesNotMatch(msg(), /Club Captain/);
  apply(', coversCaptain: false'); els.clubCaptain.checked = true; vm.runInContext('updatePricing()', ctx); // a membership-only code with Captain checked
  assert.match(msg(), /NOT APPLIED\. MAC-5YZAHJ covers the membership only/); assert.doesNotMatch(sum(), /\$0\.00/); assert.equal(els.promoBox.classList.on, 'promo-off');
  vm.runInContext('clearPromo()', ctx);
  assert.equal(els.promoClear.hidden, true); assert.equal(els.priceSummary.hidden, true); assert.equal(els.promoInput.value, ''); assert.equal(vm.runInContext('refDismissed', ctx), true);
});

test('join page: invite-link and typed codes open the box in green, Remove drops an invite code, and the founding copy says it is automatic', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(html, /#promoBox\.promo-on \{[^}]*rgba\(52,211,153/);
  assert.match(html, /document\.getElementById\('promoBox'\)\.open = true; document\.getElementById\('promoInput'\)\.value = refCode; applyPromo\(refCode, true\)/);
  assert.match(html, /id="promoClear"/);
  assert.match(html, /refCode: \(typeof refDismissed !== 'undefined' && refDismissed\) \? '' :/);
  assert.match(html, /applied automatically at checkout while spots last\. No code needed/);
  assert.match(html, /It replaces the automatic founding offer \(one free month per checkout\)/);
  assert.match(html, /state === 'cancel' \|\| state === 'offer'/);
});

test('bad promo codes never reach Stripe', async () => {
  const f = async () => { throw new Error('should not call'); };
  assert.equal(await lookupPromotion('no spaces!', env, f), null);
  assert.equal(await lookupPromotion('', env, f), null);
});
test('signup keeps terms evidence (ip, browser, page) and treats a typed MAC code as the referral', async () => {
  let saved;
  const h = createSignupHandler(async c => { saved = c; return { id: 9, inserted: true }; });
  const payload = { elapsedMs: 20000, name: 'A B', phone: '', email: 'a@b.co', competitions: '', pageUrl: 'https://x/join?q=1', requestId: randomUUID(), termsAccepted: true,
    promoCode: 'mac-k7p2qx', termsMeta: { label: 'I agree to the full Terms and Conditions.', acceptedAt: '2026-12-05T21:00:00Z', tz: 'America/Chicago', tzOffsetMin: 360, screen: '1920x1080', lang: 'en-US' },
    quiz: { gender: 'male', age: '30s', local: 'yes', athlete: 'yes', mile: 'yes', commit: 'yes', afford: 'yes' } };
  const res = await h(new Request('https://x/api/signup', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'TestBrowser/1', origin: 'https://x' }, body: JSON.stringify(payload) }));
  assert.equal(res.status, 200);
  assert.equal(saved.termsIp, '203.0.113.9'); assert.equal(saved.refCode, 'MAC-K7P2QX');
  assert.equal(saved.termsEvidence.userAgent, 'TestBrowser/1'); assert.equal(saved.termsEvidence.tz, 'America/Chicago'); assert.equal(saved.termsEvidence.termsVersion, '2026-12-05-v9');
  assert.ok(saved.termsEvidence.serverAcceptedAt);
});
