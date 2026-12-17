import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createSignupHandler } from '../lib/signup-handler.mjs';

const payload = { elapsedMs: 20000, name: 'Integration Test', phone: '202-555-0147', email: 'signup-test@example.com', competitions: 'Trail running', pageUrl: 'https://example.com/?private=omit', requestId: randomUUID(), termsAccepted: true, dob: '1990-05-01', quiz: { gender: 'male', age: '40s', zip: '76063', athlete: 'yes', mile: 'yes', trial: 'yes' } };
function request(data = payload, origin = 'https://example.com') {
  return new Request('https://example.com/api/signup', { method: 'POST', headers: { origin }, body: JSON.stringify(data) });
}

test('signup requires validated input and an acknowledged database receipt', async () => {
  let calls = 0;
  const handler = createSignupHandler(async clean => {
    calls++;
    assert.equal(clean.pageUrl, 'https://example.com/');
    assert.equal(clean.email, payload.email);
    assert.equal(clean.requestId, payload.requestId);
    return 42;
  });
  assert.equal((await handler(new Request('https://example.com/api/signup'))).status, 405);
  assert.equal((await handler(request(payload, 'https://other.example'))).status, 403);
  assert.equal((await handler(request({ name: 'Missing fields' }))).status, 400);
  for (const bad of [{ ...payload, requestId: 'invalid' }, { ...payload, termsAccepted: false }, { ...payload, email: 'invalid' }, { ...payload, dob: '1990-02-30' }]) {
    assert.equal((await handler(request(bad))).status, 400);
  }
  assert.equal(calls, 0);
  // Minimum viable lead: name, email, quiz and terms. Phone, date of birth and sports are optional.
  let minimal;
  const mh = createSignupHandler(async entry => { minimal = entry; return { id: 7, inserted: true }; });
  const min = await mh(request({ ...payload, requestId: randomUUID(), phone: '', dob: '', competitions: '', smsConsent: true }));
  assert.equal(min.status, 200);
  assert.equal(minimal.phone, ''); assert.equal(minimal.dob, null); assert.equal(minimal.smsConsent, false);
  assert.equal(minimal.competitions, 'All Pickup Competitions'); assert.equal(minimal.ageAtSignup, null);
  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', receipt: '42', qualified: true, emailed: false, checkout: false });
  for (const save of [async () => null, async () => { throw new Error('Private connection info'); }]) {
    const failure = await createSignupHandler(save)(request());
    assert.equal(failure.status, 503);
    assert.doesNotMatch(await failure.text(), /Private connection info/);
  }
});

test('SQL parameterization, deduplication and build schema are present', async () => {
  const api = await readFile(new URL('../api/signup.mjs', import.meta.url), 'utf8');
  assert.match(api, /sql`/);
  assert.match(api, /ON CONFLICT \(request_id\)/);
  assert.match(api, /RETURNING id/);
  assert.doesNotMatch(api, /script.google|agentmail|console.log/);
  const setup = await readFile(new URL('../scripts/setup-services.mjs', import.meta.url), 'utf8');
  assert.match(setup, /request_id UUID NOT NULL UNIQUE/);
  assert.match(setup, /pickupgames@agentmail\.to/);
  assert.match(setup, /encodeURIComponent\(inboxAddress\)/);
});

test('form retains inputs and submission ID on failure, confirms only success', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /data-carousel-pause|Pause slideshow|no-cors/);
  const code = html.slice(html.indexOf('function formatDobInput'), html.indexOf('function resetRosterForm'));
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: true, checked: true, textContent: '', classList: { add() {}, remove() {} } });
    return elements.get(id);
  }
  el('fullName').value = 'Integration Test'; el('mobileNumber').value = payload.phone; el('emailAddress').value = payload.email; el('dateOfBirth').value = '05/01/1990';
  const button = { textContent: 'Claim', disabled: false };
  let succeeded = false;
  const attempts = [];
  const context = vm.createContext({ trackEvent() {}, crypto: { randomUUID }, document: { getElementById: el, querySelector: () => ({ value: 'monthly' }), querySelectorAll: () => Object.entries(payload.quiz).map(([k, v]) => ({ dataset: { quiz: k }, value: v })) }, selectedSportTags: new Set(['Running']), utmSource: 'test', urlParams: new URLSearchParams(), window: { location: { origin: 'https://example.com', pathname: '/' } }, adStats: { clicks: 0, leads: [] }, saveAdStats() {}, updateAdStatsUI() {}, fetch: async (url, options) => {
    if (url === '/assets/contact.json') return { ok: false };
    assert.equal(url, '/api/signup'); attempts.push(JSON.parse(options.body));
    const data = succeeded ? { status: 'ok', receipt: '42', qualified: true, emailed: true, checkout: false } : { status: 'error', message: 'Database write failed' };
    return { ok: succeeded, status: succeeded ? 200 : 503, json: async () => data, text: async () => JSON.stringify(data) };
  } });
  vm.runInContext(code, context);
  const event = { preventDefault() {}, target: { querySelector: () => button } };
  await context.submitRosterForm(event);
  assert.equal(el('rosterError').hidden, false);
  assert.equal(el('fullName').value, 'Integration Test');
  assert.equal(context.adStats.leads.length, 0);
  assert.equal(button.disabled, false);
  assert.equal(el('confirmedName').textContent, '');
  succeeded = true;
  await context.submitRosterForm(event);
  assert.equal(attempts[0].requestId, attempts[1].requestId);
  assert.equal(attempts[1].termsAccepted, true);
  assert.equal(attempts[1].dob, payload.dob);
  assert.equal(attempts[1].quiz.mile, 'yes');
  assert.equal(el('membershipCheckout').hidden, true);
  assert.match(el('confirmedSubtext').textContent, /Badass Badge/);
  assert.equal(el('rosterError').hidden, true);
  assert.equal(el('confirmedName').textContent, 'Integration');
  assert.equal(context.adStats.leads.length, 1);
});

test('quiz scoring, welcome email copy and send guard rails', async () => {
  const { scoreQuiz } = await import('../lib/qualify.mjs');
  const { welcomeEmail, mayEmail, sendWelcomeEmail } = await import('../lib/welcome-email.mjs');
  const today = new Date('2026-11-30T12:00:00Z');
  assert.equal(scoreQuiz(payload.quiz, '1990-05-01', today).qualified, true);
  assert.deepEqual(scoreQuiz({ ...payload.quiz, mile: 'no' }, '1990-05-01', today).reasons, ['mile']);
  assert.deepEqual(scoreQuiz(payload.quiz, '2000-01-01', today).reasons, ['age']); // 26 is under 30
  assert.equal(scoreQuiz(payload.quiz, '1977-01-01', today).reasons.includes('age'), false);
  const mail = welcomeEmail({ name: 'Jake Mercer', deadline: 'Monday, December 14' });
  assert.match(mail.text, /reply to this email with your sub-13:00 mile screenshot/i);
  assert.match(mail.text, /Badass Badge/);
  assert.doesNotMatch(mail.text, /released|No receipts/i);
  assert.equal(mayEmail('a@example.com', { AGENTMAIL_API_KEY_MAC: 'k' }), false);
  assert.equal(mayEmail('a@gmail.com', {}), false);
  assert.equal(mayEmail('a@gmail.com', { AGENTMAIL_API_KEY_MAC: 'k', WELCOME_EMAIL_ALLOWLIST: '@club.com' }), false);
  assert.equal(mayEmail('a@club.com', { AGENTMAIL_API_KEY_MAC: 'k', WELCOME_EMAIL_ALLOWLIST: '@club.com' }), true);
  let sent;
  await sendWelcomeEmail({ name: 'Jake', email: 'a@club.com' }, { AGENTMAIL_API_KEY_MAC: 'k', AGENTMAIL_INBOX_ID: 'x@agentmail.to' }, async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }; return { ok: true }; });
  assert.equal(sent.url, 'https://api.agentmail.to/v0/inboxes/x%40agentmail.to/messages/send');
  assert.deepEqual(sent.body.to, ['a@club.com']);
});

test('welcome email only for new qualified signups; failures never block signup', async () => {
  let mails = 0;
  const handler = createSignupHandler(async () => ({ id: 7, inserted: true }), { afterSave: async () => { mails++; throw new Error('down'); }, checkoutEnabled: () => true });
  const ok = await (await handler(request({ ...payload, requestId: randomUUID() }))).json();
  assert.equal(ok.status, 'ok'); assert.equal(ok.checkout, false); assert.equal(mails, 1);
  const no = await (await handler(request({ ...payload, requestId: randomUUID(), quiz: { ...payload.quiz, zip: '' } }))).json();
  assert.equal(no.qualified, false); assert.equal(no.checkout, false); assert.equal(mails, 1);
  const dup = createSignupHandler(async () => ({ id: 7, inserted: false }), { afterSave: async () => { mails++; return { sent: true }; } });
  await dup(request()); assert.equal(mails, 1);
});

test('stripe checkout never auto-applies a founding coupon, even when one is configured and the trial is off', async () => {
  const { createCheckout } = await import('../lib/stripe-checkout.mjs');
  const env = { TRIAL_DAYS: '0', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x', STRIPE_FOUNDING_COUPON_ID: 'FOUNDING20' };
  const calls = [];
  const fake = () => async (url, opts) => { const p = new URLSearchParams(opts.body); calls.push(p);
    return { ok: true, json: async () => ({ url: 'https://checkout/full' }) }; };
  const a = await createCheckout({ signup: { id: 1, email: 'a@b.co' }, origin: 'https://x' }, env, fake());
  assert.equal(a.url, 'https://checkout/full'); assert.equal(a.foundingFreeMonth, false);
  assert.equal(calls[0].get('discounts[0][coupon]'), null);
  assert.equal(calls[0].get('allow_promotion_codes'), 'true');
  assert.match(calls[0].get('success_url'), /session_id=\{CHECKOUT_SESSION_ID\}/);
  assert.match(calls[0].get('cancel_url'), /\/join\?checkout=cancel$/); assert.match(calls[0].get('success_url'), /\/join\?checkout=success/);
  assert.equal(calls[0].get('mode'), 'subscription');
  const b = await createCheckout({ signup: { id: 1, email: 'a@b.co' }, origin: 'https://x' }, { ...env, FOUNDING_MODE: 'auto' }, fake());
  assert.equal(b.url, 'https://checkout/full'); assert.equal(b.foundingFreeMonth, false);
  assert.equal(calls[1].get('discounts[0][coupon]'), null);
});

test('quiz comes first; DOB is a MM/DD/YYYY text field converted to ISO', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  const form = html.slice(html.indexOf('<form id="rosterForm"'));
  assert.ok(form.indexOf('id="quiz_man"') < form.indexOf('id="fullName"'));
  assert.ok(form.indexOf('id="quiz_commit"') < form.indexOf('id="dateOfBirth"'));
  assert.match(html, /id="dateOfBirth"[^>]*placeholder="MM\/DD\/YYYY"/);
  const code = html.slice(html.indexOf('function formatDobInput'), html.indexOf('let rosterRequestId'));
  const ctx = vm.createContext({}); vm.runInContext(code, ctx);
  const input = { value: '01051990' }; ctx.formatDobInput(input); assert.equal(input.value, '01/05/1990');
  assert.equal(ctx.dobToIso('01/05/1990'), '1990-01-05'); assert.equal(ctx.dobToIso('1/5/90'), '');
  assert.equal(ctx.dobToIso('12/31/1990'), '1990-12-31');
  assert.equal(ctx.dobToIso('31/12/1990'), '');
  assert.equal(ctx.dobToIso('02/29/2000'), '2000-02-29');
  assert.equal(ctx.dobToIso('02/29/2001'), '');
  assert.equal(ctx.dobToIso('04/31/1990'), '');
  assert.equal(ctx.dobToIso('00/12/1990'), '');
});

test('qualified signup is saved as pending BEFORE redirecting to Stripe; no welcome email until paid', async () => {
  const order = []; let mails = 0;
  const handler = createSignupHandler(async clean => { order.push('save:' + clean.paymentStatus); assert.equal(clean.termsVersion.length > 0, true); return { id: 9, inserted: true }; },
    { afterSave: async () => { mails++; }, checkoutEnabled: () => true, startCheckout: async (clean, id) => { order.push('checkout:' + id); return { url: 'https://checkout.stripe.com/x' }; } });
  const body = await (await handler(request({ ...payload, requestId: randomUUID() }))).json();
  assert.deepEqual(order, ['save:pending', 'checkout:9']);
  assert.equal(body.checkoutUrl, 'https://checkout.stripe.com/x'); assert.equal(mails, 0);
  const failing = createSignupHandler(async () => ({ id: 10, inserted: true }), { checkoutEnabled: () => true, startCheckout: async () => { throw new Error('stripe down'); } });
  const f = await (await failing(request({ ...payload, requestId: randomUUID() }))).json();
  assert.equal(f.status, 'ok'); assert.equal(f.checkout, true); assert.equal(f.checkoutUrl, undefined);
  const noStripe = createSignupHandler(async clean => { assert.equal(clean.paymentStatus, 'none'); return 11; });
  assert.equal((await noStripe(request({ ...payload, requestId: randomUUID() }))).status, 200);
});

test('webhook signature and paid detection', async () => {
  const { verifyWebhook, sessionPaid } = await import('../lib/stripe-checkout.mjs');
  const { createHmac } = await import('node:crypto');
  const t = Math.floor(Date.now() / 1000); const body = '{"a":1}';
  const sig = createHmac('sha256', 'whsec_x').update(`${t}.${body}`).digest('hex');
  assert.equal(verifyWebhook(body, `t=${t},v1=${sig}`, 'whsec_x'), true);
  assert.equal(verifyWebhook(body, `t=${t},v1=${sig}`, 'whsec_y'), false);
  assert.equal(sessionPaid({ status: 'complete', payment_status: 'no_payment_required' }), true);
  assert.equal(sessionPaid({ status: 'open', payment_status: 'unpaid' }), false);
});

test('terms block replaces the 3 rules and is required', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /ruleCheck|Confirm All 3 Rules/);
  assert.match(html, /id="termsCheck" required/);
  // One short line: agree to the full Terms (linked). The long terms live on /terms; time, IP and browser are logged on submit.
  assert.match(html, /I agree to the full <a href="\/terms"[^>]*>Terms and Conditions<\/a>/);
  assert.match(html, /termsMeta: \(typeof termsMeta/);
  assert.doesNotMatch(html, /gym squad/i);
  assert.doesNotMatch(html, /10:00|10-minute/);
});

test('4-question quiz, cancel/contact pages, workouts messaging', async () => {
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  const { QUIZ, scoreQuiz } = await import('../lib/qualify.mjs');
  assert.equal(QUIZ.length, 6); // gender, age, zip, athlete, mile, trial
  assert.deepEqual(scoreQuiz({ ...payload.quiz, mile: 'no' }, '1990-05-01', new Date('2026-11-30')).reasons, ['mile']);
  assert.doesNotMatch(html, /<select/);
  for (const q of QUIZ) assert.match(html, new RegExp(`id="quiz_${q.id}"`));
  assert.match(html, /Congratulations, <span class="text-gold">you qualify!<\/span>/);
  const { welcomeEmail } = await import('../lib/welcome-email.mjs');
  const mail = welcomeEmail({ name: 'Greg', deadline: 'x' });
  assert.match(mail.text, /A pickup game counts\./); assert.match(mail.html, /A pickup game counts\./);
  for (const page of ['cancel', 'contact', 'about']) {
    const p = await readFile(new URL(`../${page}.html`, import.meta.url), 'utf8');
    assert.match(p, /href="\/cancel"/); assert.match(p, /href="\/contact"/);
  }
  const cancel = await readFile(new URL('../cancel.html', import.meta.url), 'utf8');
  assert.match(cancel, /mailto:pickupgames@agentmail\.to\?subject=Cancel%20my%20membership/);
  assert.match(cancel, /end of your current billing period/);
});

test('homepage has no form; CTAs go to /join; SMS consent optional and stored', async () => {
  const home = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /id="rosterForm"|id="roster"/);
  assert.match(home, /href="\/join"[^>]*>\s*<span aria-hidden="true" class="text-xs">◆<\/span> Start Your Free Trial/);
  assert.doesNotMatch(home, /href="#roster"/);
  assert.doesNotMatch(home, /gym squad|10:00|10-minute|7 days/i);
  const join = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(join, /<input type="checkbox" id="smsConsent" class=/);
  assert.doesNotMatch(join, /id="smsConsent"[^>]*(required|checked)/);
  assert.match(join, /Reply STOP to opt out/);
  const terms = await readFile(new URL('../terms.html', import.meta.url), 'utf8');
  assert.match(terms, /SMS \/ Text Messages/);
  let saved;
  const handler = createSignupHandler(async clean => { saved = clean; return 5; });
  await handler(request({ ...payload, requestId: randomUUID() })); assert.equal(saved.smsConsent, false);
  await handler(request({ ...payload, requestId: randomUUID(), smsConsent: true })); assert.equal(saved.smsConsent, true);
});

test('promo codes: monthly field shown when trial is off, whatever the retired founding settings say', async () => {
  const { createCheckout } = await import('../lib/stripe-checkout.mjs');
  const signup = { signup: { id: 1, email: 'a@b.co' }, origin: 'https://x' };
  const run = async (env, couponOk = true) => { const calls = [];
    const r = await createCheckout(signup, { TRIAL_DAYS: '0', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x', ...env }, async (url, opts) => {
      const p = new URLSearchParams(opts.body); calls.push(p);
      if (p.get('discounts[0][coupon]') && p.get('allow_promotion_codes')) throw new Error('Stripe forbids both');
      return { ok: p.get('discounts[0][coupon]') ? couponOk : true, json: async () => ({ id: 'cs_1', url: 'u' }) }; });
    return { r, calls }; };
  let { r, calls } = await run({ STRIPE_FOUNDING_COUPON_ID: 'C' });
  assert.equal(r.foundingFreeMonth, false); assert.equal(calls.length, 1);
  assert.equal(calls[0].get('discounts[0][coupon]'), null); assert.equal(calls[0].get('allow_promotion_codes'), 'true');
  ({ r, calls } = await run({ STRIPE_FOUNDING_COUPON_ID: 'C', FOUNDING_MODE: 'auto' }));
  assert.equal(r.foundingFreeMonth, false); assert.equal(calls.length, 1);
  assert.equal(calls[0].get('discounts[0][coupon]'), null); assert.equal(calls[0].get('allow_promotion_codes'), 'true');
  ({ r, calls } = await run({ STRIPE_FOUNDING_COUPON_ID: '' }));
  assert.equal(calls.length, 1); assert.equal(calls[0].get('allow_promotion_codes'), 'true');
  ({ r, calls } = await run({ STRIPE_FOUNDING_COUPON_ID: 'C', FOUNDING_MODE: 'code' }));
  assert.equal(calls.length, 1); assert.equal(calls[0].get('discounts[0][coupon]'), null); assert.equal(calls[0].get('allow_promotion_codes'), 'true');
  const join = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(join, /Monthly members can enter eligible promo codes/);
});

test('terms v11: 30-day free trial, no refunds after', async () => {
  const { TERMS_VERSION } = await import('../lib/signup-handler.mjs');
  assert.equal(TERMS_VERSION, '2026-12-11-v11');
  for (const f of ['terms.html']) {
    const h = await readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(h, /Your first 30 days are a free trial/);
    assert.doesNotMatch(h, /next billing cycle based on|two months free|2 months free/i);
  }
  const join = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(join, /Finish your free trial/);
});

test('age gate: quiz asks for an age band (20s-60s+) and the club is for men over 30 (server and form)', async () => {
  const { scoreQuiz, QUIZ } = await import('../lib/qualify.mjs');
  const today = new Date('2026-12-01T12:00:00Z');
  assert.ok(QUIZ.some(q => q.id === 'age' && Object.keys(q.options).join() === '20s,30s,40s,50s,60s+' && q.pass.join() === '30s,40s,50s,60s+'));
  assert.deepEqual(scoreQuiz({ ...payload.quiz, age: '20s' }, '1990-05-01', today).reasons, ['age']);
  assert.equal(scoreQuiz({ ...payload.quiz, age: '60s+' }, '1990-05-01', today).meetsProfile, true);
  assert.equal(scoreQuiz({ ...payload.quiz }, '1990-05-01', today).qualified, true);
  // Boundaries on 2026-12-01: born 1996-12-01 is exactly 30 (passes); 1996-12-02 is 29 (fails); 1926-12-01 is 100 (no upper limit).
  assert.equal(scoreQuiz(payload.quiz, '1996-12-01', today).meetsProfile, true);
  assert.deepEqual(scoreQuiz(payload.quiz, '1996-12-02', today).reasons, ['age']);
  assert.equal(scoreQuiz(payload.quiz, '1976-12-02', today).meetsProfile, true);
  assert.equal(scoreQuiz(payload.quiz, '1926-12-01', today).meetsProfile, true);
  // A missing age answer no longer blocks, but it is recorded as outside the profile.
  const { age: _omit, ...noAge } = payload.quiz;
  assert.equal(scoreQuiz(noAge, '1990-05-01', today).qualified, true);
  assert.equal(scoreQuiz(noAge, '1990-05-01', today).meetsProfile, false);
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.match(html, /id="quiz_age"/);
  assert.equal((html.match(/data-dot="\d"/g) || []).length, QUIZ.length);
  assert.match(html, /dobAge < 30\)/);
});

test('bot protection: honeypot, too-fast submits and rate limit', async () => {
  let saves = 0;
  const save = async () => { saves++; return 7; };
  const handler = createSignupHandler(save);
  const trap = await handler(request({ ...payload, website: 'http://spam.example' }));
  assert.equal(trap.status, 200);
  assert.equal((await trap.json()).receipt, '0');
  assert.equal((await handler(request({ ...payload, elapsedMs: 500 }))).status, 400);
  const { elapsedMs, ...noTiming } = payload;
  assert.equal((await handler(request(noTiming))).status, 400);
  assert.equal(saves, 0);
  const limited = createSignupHandler(save, { allowSignup: async () => false });
  assert.equal((await limited(request())).status, 429);
  const broken = createSignupHandler(save, { allowSignup: async () => { throw new Error('db down'); } });
  assert.equal((await broken(request())).status, 200);
  assert.equal(saves, 1);
});

test('any man qualifies; the rest of the quiz is recorded for reporting', async () => {
  const { scoreQuiz } = await import('../lib/qualify.mjs');
  const today = new Date('2026-12-01T12:00:00Z');
  const r = scoreQuiz({ ...payload.quiz, mile: 'no', local: 'no', athlete: 'no' }, '1960-01-01', today);
  assert.equal(r.qualified, true);
  assert.equal(r.meetsProfile, false);
  assert.deepEqual(r.reasons.sort(), ['athlete', 'mile']); // age 66 is over 30, so it is not a reason
  assert.equal(r.age, 66);
  assert.equal(scoreQuiz({ ...payload.quiz, gender: 'female' }, '1990-05-01', today).qualified, false);
  assert.equal(scoreQuiz(payload.quiz, '1990-05-01', today).meetsProfile, true);
  let saved;
  const handler = createSignupHandler(async e => { saved = e; return { id: 9, inserted: true }; }, { checkoutEnabled: () => false });
  await handler(request({ ...payload, requestId: randomUUID(), dob: '1960-01-01', quiz: { ...payload.quiz, mile: 'no' } }));
  assert.equal(saved.qualified, true); assert.equal(saved.meetsProfile, false); assert.equal(saved.quizReasons, 'mile'); assert.equal(saved.quizAnswers.mile, 'no');
});

test('join page has no nested form and no hidden required inputs that block the signup submit', async () => {
  const html = (await import('node:fs')).readFileSync(new URL('../join.html', import.meta.url), 'utf8');
  const start = html.indexOf('<form id="rosterForm"');
  const end = html.indexOf('</form>', start);
  assert.ok(start > 0 && end > start);
  const form = html.slice(start, end);
  assert.ok(!/<form\b/.test(form.slice(10)), 'rosterForm must not contain another <form>');
  for (const id of ['qwName', 'qwEmail', 'qwZip']) {
    const tag = form.match(new RegExp(`<input id="${id}"[^>]*>`))[0];
    assert.ok(!/\brequired\b/.test(tag), `${id} must not be required inside the signup form`);
  }
});

test('quiz: gender gate (female goes to waitlist), zip, played sports, 13-minute mile and free-trial questions with the requested wording', async () => {
  const { QUIZ } = await import('../lib/qualify.mjs');
  assert.deepEqual(QUIZ.map(q => q.id), ['gender', 'age', 'zip', 'athlete', 'mile', 'trial']);
  assert.equal(QUIZ.find(q => q.id === 'athlete').question, 'Did you play sports?');
  assert.equal(QUIZ.find(q => q.id === 'athlete').hint, '(High school, college, club or military)');
  assert.equal(QUIZ.find(q => q.id === 'mile').question, 'Can you run a 13-minute mile?');
  assert.equal(QUIZ.find(q => q.id === 'trial').question, 'Do you want a free trial before your membership begins?');
  const html = await readFile(new URL('../join.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /Are you male|Are you a man|founding members\)/);
});


test('waitlist: clubs are check-all; zip is required only for a men\'s club outside Mansfield', async () => {
  const { cleanWaitlist } = await import('../lib/waitlist.mjs');
  const who = { name: 'Sam', email: 'sam@example.com' };
  assert.equal(cleanWaitlist({ ...who, interest: 'womens', zip: '' }).interest, 'womens');
  assert.equal(cleanWaitlist({ ...who, interest: 'coed', zip: '76063' }).zip, '76063');
  assert.match(cleanWaitlist({ ...who, interest: 'coed', zip: '76' }).error, /zip/i);
  assert.match(cleanWaitlist({ ...who, interest: 'mens-other-area', zip: '' }).error, /zip/i);
  assert.equal(cleanWaitlist({ ...who, interest: 'mens-other-area', zip: '75001' }).zip, '75001');
  for (const f of ['join.html', 'waitlist.html']) {
    const html = await readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /type="radio" name="(qwInterest|interest)"/); assert.match(html, /type="checkbox" name="(qwInterest|interest)" value="mens-other-area"/);
  }
});

test('"Mansfield, TX" never breaks across lines in visible text', async () => {
  for (const f of ['index.html', 'contact.html', 'pickup-games-mansfield-tx.html', 'portal.html', 'share.html', 'lib/email-templates.mjs']) {
    const text = await readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    const loose = text.split('\n').filter(l => /Mansfield, TX/.test(l) && !/<meta |<title|content="|"name"|"description"/.test(l));
    assert.deepEqual(loose, [], `${f} has a breakable "Mansfield, TX"`);
  }
});

test('default monthly checkout is a real 30-day Stripe trial (TRIAL_DAYS), never stacked with a discount; annual has none', async () => {
  const { createCheckout, trialLength } = await import('../lib/stripe-checkout.mjs');
  assert.equal(trialLength({}), 30); assert.equal(trialLength({ TRIAL_DAYS: '14' }), 14); assert.equal(trialLength({ TRIAL_DAYS: '0' }), 0); assert.equal(trialLength({ TRIAL_DAYS: 'abc' }), 30);
  const run = async (period, env = {}) => { let sent; await createCheckout({ signup: { id: 5, email: 'a@b.co' }, origin: 'https://x.test', billingPeriod: period }, { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x', STRIPE_ANNUAL_PRICE_ID: 'price_y', STRIPE_FOUNDING_COUPON_ID: 'C', ...env }, async (url, o) => { if (String(url).endsWith('checkout/sessions')) sent = new URLSearchParams(o.body); return { ok: true, json: async () => ({ id: 'cs_1', url: 'https://stripe.test/c' }) }; }); return sent; };
  const m = await run('monthly');
  assert.equal(m.get('subscription_data[trial_period_days]'), '30'); assert.equal(m.get('discounts[0][coupon]'), null);
  assert.equal((await run('monthly', { TRIAL_DAYS: '14' })).get('subscription_data[trial_period_days]'), '14');
  const off = await run('monthly', { TRIAL_DAYS: '0' });
  assert.equal(off.get('subscription_data[trial_period_days]'), null); assert.equal(off.get('discounts[0][coupon]'), null);
  const annual = await run('annual');
  assert.equal(annual.get('subscription_data[trial_period_days]'), null); assert.equal(annual.get('discounts[0][coupon]'), null);
  assert.equal(annual.get('allow_promotion_codes'), null);
});

test('join page: ?preview=1 shows the post-payment page without tracking; analytics only via the consent banner', async () => {
  const { readFileSync } = await import('node:fs');
  const join = readFileSync(new URL('../join.html', import.meta.url), 'utf8');
  // Analytics and the Meta pixel load only through the consent banner (assets/consent.js), never inline on this page.
  assert.match(join, /assets\/consent\.js/);
  assert.ok(!/googletagmanager\.com\/gtag\/js/.test(join) && !/fbq\('init'/.test(join));
  const block = join.slice(join.indexOf("state === 'success' && MAC_PREVIEW"), join.indexOf("if (state === 'success') {\n                const sessionId"));
  assert.match(block, /showRosterConfirmation/); assert.ok(!/fetch|trackPaidSignup|gtag|fbq/.test(block));
});

test('mile proof: only real small images are accepted, routes are mounted, admin routes need the owner session', async () => {
  const { parseProof, MAX_PROOF_BYTES, mileProofRoutes } = await import('../lib/mile-proof-api.mjs');
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
  assert.equal(parseProof(jpeg).type, 'image/jpeg');
  assert.equal(parseProof('data:image/jpeg;base64,' + Buffer.from('not an image').toString('base64')), null);
  assert.equal(parseProof('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(parseProof('data:image/png;base64,' + Buffer.alloc(MAX_PROOF_BYTES + 10, 1).toString('base64')), null);
  for (const k of ['proof-status', 'proof-upload', 'admin-proofs', 'admin-proof-image', 'admin-proof-review', 'admin-photo']) assert.ok(mileProofRoutes[k], k);
  const { readFileSync } = await import('node:fs');
  const api = readFileSync(new URL('../lib/account-api.mjs', import.meta.url), 'utf8');
  assert.match(api, /\.\.\.mileProofRoutes/);
  const m = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(m.display, 'standalone'); assert.ok(m.icons.some(i => i.sizes === '512x512'));
});

test('captain welcome email template exists, is hand-sent, and links to the member login', async () => {
  const { TEMPLATES, render } = await import('../lib/email-templates.mjs');
  const t = TEMPLATES['captain-welcome'];
  assert.equal(t.manual, true);
  const body = render(t.defaults.text, t.sample);
  assert.match(body, /Club Captain/); assert.match(body, /schedule your own pickup games/); assert.match(body, /\/portal/);
  assert.ok(!/\{\{/.test(body));
});

test('admin can add games without being a Captain: route mounted, posts live, skips Captain caps', async () => {
  const { adminRoutes } = await import('../lib/admin-api.mjs');
  assert.equal(adminRoutes['admin-event-create'][0], 'POST');
  const src = await readFile(new URL('../lib/admin-api.mjs', import.meta.url), 'utf8');
  assert.match(src, /async function createGames/); assert.match(src, /'approved'/); assert.doesNotMatch(src.split('async function createGames')[1].split('export const adminRoutes')[0], /MAX_EVENTS_PER_DAY/);
  const admin = await readFile(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /id="gbAll"/); assert.match(admin, /Preload 10 games/); assert.match(admin, /admin-event-create/);
});

test('homepage waitlist: women\'s and coed groups, name + email + zip required, posts to waitlist-join', async () => {
  const home = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(home, /id="wlHome"/); assert.match(home, /COMING SOON/); assert.match(home, /Women's and coed groups are coming/);
  assert.match(home, /action=waitlist-join/); assert.match(home, /Enter your 5-digit zip code/);
  assert.match(home, /value="womens"/); assert.match(home, /value="coed"/); assert.doesNotMatch(home.split('id="wlHome"')[1].split('</form>')[0], /mens-other-area/);
});

test('quiz gender gate: only a man with a zip qualifies', async () => {
  const { scoreQuiz } = await import('../lib/qualify.mjs');
  const q = { gender: 'male', zip: '76063', athlete: 'yes', mile: 'yes', trial: 'yes' };
  assert.equal(scoreQuiz(q, '').qualified, true);
  assert.equal(scoreQuiz({ ...q, gender: 'female' }, '').qualified, false);
  assert.equal(scoreQuiz({ ...q, gender: '' }, '').qualified, false);
});
