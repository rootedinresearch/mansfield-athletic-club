import { scoreQuiz, validDob } from './qualify.mjs';
import { cleanRef } from './referrals.mjs';

export const TERMS_VERSION = '2026-12-11-v11';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

// save(clean) must INSERT the row (payment_status 'pending' when checkout follows)
// before anything else happens, so contact info persists if payment is abandoned.
// startCheckout(clean, id, origin) -> { url } | null when Stripe isn't configured.
// afterSave(clean) -> welcome email, used only when there is no checkout step.
// Bot protection: allowSignup(request) -> false when this client is over the rate limit; a filled honeypot
// field or an implausibly fast submit (page load to submit) is rejected before anything is saved.
export const MIN_FILL_MS = 3000;
export function createSignupHandler(save, { afterSave, checkoutEnabled = () => false, startCheckout, allowSignup = async () => true } = {}) {
  return async request => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const siteOrigin = new URL(request.url).origin;
    const origin = request.headers.get('origin');
    if (origin && origin !== siteOrigin) {
      return reply({ status: 'error', message: 'Please submit from the signup page.' }, 403);
    }
    let payload;
    try {
      const raw = await request.text();
      if (raw.length > 20000) return reply({ status: 'error', message: 'Signup is too long.' }, 413);
      payload = JSON.parse(raw);
    } catch { return reply({ status: 'error', message: 'Invalid signup.' }, 400); }
    if (payload && typeof payload.website === 'string' && payload.website.trim()) {
      // Honeypot: real visitors never see this field. Pretend success so bots don't adapt; save nothing.
      return reply({ status: 'ok', receipt: '0', qualified: false, emailed: false, checkout: false });
    }
    if (payload && !(Number(payload.elapsedMs) >= MIN_FILL_MS)) {
      return reply({ status: 'error', message: 'That was too fast. Please review your answers and submit again.' }, 400);
    }
    try { if (!(await allowSignup(request))) return reply({ status: 'error', message: 'Too many attempts. Please try again in an hour.' }, 429); }
    catch { /* fail open: a limiter outage must not block real signups */ }
    if (!payload || !['name', 'email'].every(key => typeof payload[key] === 'string' && payload[key].trim())) {
      return reply({ status: 'error', message: 'Name and email are required.' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email.trim()) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.requestId || '')) {
      return reply({ status: 'error', message: 'Enter a valid email address.' }, 400);
    }
    if (payload.termsAccepted !== true) {
      return reply({ status: 'error', message: 'Please agree to the Terms and Conditions.' }, 400);
    }
    // Date of birth is optional (the quiz asks for an age band, and the club is for men over 30); when given it must be real.
    const dobGiven = typeof payload.dob === 'string' && payload.dob.trim() !== '';
    if (dobGiven && !validDob(payload.dob)) {
      return reply({ status: 'error', message: 'Enter a valid date of birth (MM/DD/YYYY), or leave it blank.' }, 400);
    }
    const billingPeriod = payload.billingPeriod || 'monthly';
    const scheduleDelivery = ['email', 'text', 'both'].includes(payload.scheduleDelivery) ? payload.scheduleDelivery : 'email';
    if (!['monthly', 'annual'].includes(billingPeriod)) return reply({ status: 'error', message: 'Choose monthly or annual billing.' }, 400);
    const limits = { name: 200, phone: 80, email: 320, competitions: 2000, utmSource: 200, utmCampaign: 500, pageUrl: 2000, refCode: 40, promoCode: 40 };
    const clean = { clubCaptain: payload.clubCaptain === true, billingPeriod, scheduleDelivery, requestId: payload.requestId, rulesConfirmed: true, termsAccepted: true, termsVersion: TERMS_VERSION };
    for (const [key, limit] of Object.entries(limits)) {
      clean[key] = typeof payload[key] === 'string' ? payload[key].trim().slice(0, limit) : '';
    }
    clean.email = clean.email.toLowerCase();
    try { const page = new URL(clean.pageUrl); clean.pageUrl = page.origin + page.pathname; }
    catch { clean.pageUrl = ''; }
    // A member referral code typed into the promo box is the referral; any other code is a Stripe promotion code.
    const typedRef = cleanRef(clean.promoCode);
    if (typedRef) clean.refCode = typedRef;
    // Evidence that the person accepted the Terms: server time (terms_accepted_at), IP, browser and the page they saw.
    const h = name => (request.headers.get(name) || '').slice(0, 400);
    const ip = (h('x-forwarded-for') || h('x-real-ip')).split(',')[0].trim().slice(0, 64);
    const t = payload.termsMeta && typeof payload.termsMeta === 'object' ? payload.termsMeta : {};
    const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    clean.termsIp = ip;
    clean.termsEvidence = { ip, userAgent: h('user-agent'), acceptLanguage: h('accept-language').slice(0, 100), referer: h('referer').slice(0, 300),
      pageUrl: clean.pageUrl, termsVersion: TERMS_VERSION, label: s(t.label, 200), clientAcceptedAt: s(t.acceptedAt, 40), tz: s(t.tz, 60),
      tzOffsetMin: Number.isFinite(Number(t.tzOffsetMin)) ? Number(t.tzOffsetMin) : null, screen: s(t.screen, 20), lang: s(t.lang, 20),
      requestId: clean.requestId, serverAcceptedAt: new Date().toISOString(),
      trackingOptOut: payload.trackingOptOut === true }; // visitor opted out of ad tracking: no server-side ad conversions
    clean.smsConsent = payload.smsConsent === true && clean.phone !== '';
    if (!clean.smsConsent && clean.scheduleDelivery !== 'email') clean.scheduleDelivery = 'email'; // never text without the consent box
    clean.dob = dobGiven ? payload.dob : null;
    if (!clean.competitions) clean.competitions = 'All Pickup Competitions';
    const quiz = scoreQuiz(payload.quiz, clean.dob);
    clean.quizAnswers = quiz.answers;
    clean.qualified = quiz.qualified;
    clean.meetsProfile = quiz.meetsProfile;
    clean.quizReasons = quiz.reasons.join(',');
    clean.ageAtSignup = quiz.age;
    const withCheckout = clean.qualified && checkoutEnabled() && Boolean(startCheckout);
    clean.paymentStatus = withCheckout ? 'pending' : 'none';
    let saved;
    try {
      saved = await save(clean);
      const id = typeof saved === 'object' && saved !== null ? saved.id : saved;
      if (!id) throw new Error('Missing database receipt');
      saved = { id, inserted: typeof saved === 'object' && saved !== null ? saved.inserted !== false : true };
    } catch {
      console.error('Roster database write failed');
      return reply({ status: 'error', message: 'Could not confirm your signup. Please retry; the same submission will not create a duplicate.' }, 503);
    }
    if (withCheckout) {
      try {
        const session = await startCheckout(clean, saved.id, siteOrigin);
        if (session?.url) {
          return reply({ status: 'ok', receipt: String(saved.id), qualified: true, emailed: false, checkout: true, checkoutUrl: session.url });
        }
      } catch (err) {
        // A validated offer Stripe would not honor: tell the person instead of sending them to a full-price page.
        if (err && err.offer) return reply({ status: 'error', code: 'offer_failed', message: err.message, receipt: String(saved.id) }, 422);
        console.error('Stripe checkout failed');
      }
      // Signup is saved (payment_status 'pending'); confirmation page offers a retry button.
      return reply({ status: 'ok', receipt: String(saved.id), qualified: true, emailed: false, checkout: true,
        message: 'Your spot is saved, but payment could not start. Tap Start Membership to try again.' });
    }
    let emailed = false;
    if (afterSave && saved.inserted && clean.qualified) {
      try { emailed = Boolean((await afterSave(clean))?.sent); }
      catch { console.error('Welcome email failed'); }
    }
    return reply({ status: 'ok', receipt: String(saved.id), qualified: clean.qualified, emailed,
      checkout: withCheckout });
  };
}
