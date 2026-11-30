// Public Apps Script receiver supplied by the site owner, not a credential.
const receiver = 'https://script.google.com/macros/s/AKfycby-xuUUpPkc55SvUePzDBiZXWAL92oE5l46CqhZEy8i-kY-vgkDnULP355alxt2YhSZWg/exec';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      return reply({ status: 'error', message: 'Please submit from the signup page.' }, 403);
    }
    let payload;
    try {
      const raw = await request.text();
      if (raw.length > 20000) return reply({ status: 'error', message: 'Signup is too long.' }, 413);
      payload = JSON.parse(raw);
    } catch {
      return reply({ status: 'error', message: 'Invalid signup.' }, 400);
    }
    if (!payload || !['name', 'phone', 'email'].every(key =>
      typeof payload[key] === 'string' && payload[key].trim()
    )) {
      return reply({ status: 'error', message: 'Name, phone, and email are required.' }, 400);
    }
    const limits = { name: 200, phone: 80, email: 320, competitions: 2000, utmSource: 200, utmCampaign: 500, pageUrl: 2000 };
    const clean = { submittedAt: new Date().toISOString() };
    for (const [key, limit] of Object.entries(limits)) {
      clean[key] = typeof payload[key] === 'string' ? payload[key].trim().slice(0, limit) : '';
    }
    // Do not forward query parameters that may contain preview-access tokens.
    try { clean.pageUrl = new URL(clean.pageUrl).origin + new URL(clean.pageUrl).pathname; }
    catch { clean.pageUrl = ''; }
    try {
      const response = await fetch(receiver, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(clean),
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        console.error('Signup receiver HTTP failure', response.status);
        return reply({ status: 'error', code: 'GOOGLE_ACCESS', message: 'Google Sheets is unavailable. Your signup was not confirmed. Please contact the organizer.' }, 502);
      }
      let result;
      try { result = await response.json(); }
      catch {
        console.error('Signup receiver returned a non-JSON response');
        return reply({ status: 'error', code: 'GOOGLE_DEPLOYMENT', message: 'Google signup access needs attention. Your signup was not confirmed. Please contact the organizer.' }, 502);
      }
      if (result?.status !== 'ok') {
        console.error('Signup receiver rejected write');
        return reply({ status: 'error', code: 'GOOGLE_WRITE', message: 'Google Sheets could not save your signup. Please contact the organizer; your entry is not confirmed.' }, 502);
      }
      return reply({ status: 'ok' });
    } catch {
      console.error('Signup receiver network failure or timeout');
      return reply({ status: 'error', code: 'GOOGLE_NETWORK', message: 'Could not confirm your signup. Check with the organizer before retrying to avoid a duplicate entry.' }, 504);
    }
  },
};
