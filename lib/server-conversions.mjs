import { createHash } from 'node:crypto';
import { SITE_URL } from './welcome-email.mjs';

// Server-side ad conversions. The browser pixel and Google tag can miss a purchase (ad blockers, a closed tab,
// a visitor who never returns to the success page); the Stripe webhook never does. Each send is deduplicated
// against the browser event so nothing is counted twice:
//   GA4  purchase  transaction_id = Stripe Checkout Session id (GA4 drops a repeated transaction_id)
//   Meta Purchase  event_id       = Stripe Checkout Session id (join.html's pixel call uses eventID: sessionId)
// Needs GA4_API_SECRET (GA4 > Admin > Data streams > Measurement Protocol API secrets) and/or META_CAPI_TOKEN
// (Meta Events Manager > Pixel > Settings > Conversions API > Generate access token). Without them this does nothing.
// A visitor who opted out (the notice's Opt out button or Global Privacy Control) is never sent.
export const GA4_MEASUREMENT_ID = 'G-4NXZP3DL0R';
export const META_PIXEL_ID = '1146083675004600';
const META_API_VERSION = 'v21.0';

export function conversionsConfigured(env = process.env) {
  return Boolean(env.GA4_API_SECRET || env.META_CAPI_TOKEN);
}

const sha256 = v => createHash('sha256').update(String(v || '').trim().toLowerCase()).digest('hex');

export function buildGa4Purchase({ session, purchase, signupId, source }) {
  const params = {
    transaction_id: session.id, currency: purchase.currency || 'USD', value: purchase.value,
    items: [{ item_id: 'founding-membership', item_name: 'Mansfield Athletic Club Membership' }],
    engagement_time_msec: 100, server_side: true,
  };
  if (source && source !== 'direct') params.campaign_source = source;
  return { client_id: `mac.${signupId}`, events: [{ name: 'purchase', params }] };
}

export function buildMetaPurchase({ session, purchase, email, evidence = {}, nowSec = Math.floor(Date.now() / 1000) }) {
  const user = { em: [sha256(email)] };
  if (evidence.ip) user.client_ip_address = evidence.ip;
  if (evidence.userAgent) user.client_user_agent = evidence.userAgent;
  return { data: [{
    event_name: 'Purchase', event_time: nowSec, event_id: session.id, action_source: 'website',
    event_source_url: `${SITE_URL}/join`, user_data: user,
    custom_data: { value: purchase.value, currency: purchase.currency || 'USD', content_name: 'MAC membership', content_type: 'product',
      content_ids: [purchase.plan || 'membership'], ...(purchase.chargedToday != null ? { charged_today: purchase.chargedToday } : {}) },
  }] };
}

async function post(url, body, fetchImpl) {
  const r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) });
  return r.ok;
}

// Returns { ok, ga4, meta } where each channel is 'sent', 'skipped' (not configured or opted out) or 'failed'.
export async function sendServerPurchase({ session, purchase, signupId, email, source, evidence = {}, optOut = false }, env = process.env, fetchImpl = fetch) {
  const out = { ok: true, ga4: 'skipped', meta: 'skipped' };
  if (optOut || !session?.id) return out;
  if (env.GA4_API_SECRET) {
    try {
      const url = `https://www.google-analytics.com/mp/collect?measurement_id=${GA4_MEASUREMENT_ID}&api_secret=${encodeURIComponent(env.GA4_API_SECRET)}`;
      out.ga4 = (await post(url, buildGa4Purchase({ session, purchase, signupId, source }), fetchImpl)) ? 'sent' : 'failed';
    } catch { out.ga4 = 'failed'; }
  }
  if (env.META_CAPI_TOKEN && email) {
    try {
      const url = `https://graph.facebook.com/${META_API_VERSION}/${META_PIXEL_ID}/events?access_token=${encodeURIComponent(env.META_CAPI_TOKEN)}`;
      out.meta = (await post(url, buildMetaPurchase({ session, purchase, email, evidence }), fetchImpl)) ? 'sent' : 'failed';
    } catch { out.meta = 'failed'; }
  }
  out.ok = out.ga4 !== 'failed' && out.meta !== 'failed';
  return out;
}
