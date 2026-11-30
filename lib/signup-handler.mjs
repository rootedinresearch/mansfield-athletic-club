function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function createSignupHandler(save) {
  return async request => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      return reply({ status: 'error', message: 'Please submit from the signup page.' }, 403);
    }
    let payload;
    try {
      const raw = await request.text();
      if (raw.length > 20000) return reply({ status: 'error', message: 'Signup is too long.' }, 413);
      payload = JSON.parse(raw);
    } catch { return reply({ status: 'error', message: 'Invalid signup.' }, 400); }
    if (!payload || !['name', 'phone', 'email'].every(key => typeof payload[key] === 'string' && payload[key].trim())) {
      return reply({ status: 'error', message: 'Name, phone, and email are required.' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email.trim()) || payload.rulesConfirmed !== true ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.requestId || '')) {
      return reply({ status: 'error', message: 'Confirm the membership rules and enter a valid email address.' }, 400);
    }
    const limits = { name: 200, phone: 80, email: 320, competitions: 2000, utmSource: 200, utmCampaign: 500, pageUrl: 2000 };
    const clean = { requestId: payload.requestId, rulesConfirmed: true };
    for (const [key, limit] of Object.entries(limits)) {
      clean[key] = typeof payload[key] === 'string' ? payload[key].trim().slice(0, limit) : '';
    }
    clean.email = clean.email.toLowerCase();
    try { const page = new URL(clean.pageUrl); clean.pageUrl = page.origin + page.pathname; }
    catch { clean.pageUrl = ''; }
    try {
      const id = await save(clean);
      if (!id) throw new Error('Missing database receipt');
      return reply({ status: 'ok', receipt: String(id) });
    } catch {
      console.error('Roster database write failed');
      return reply({ status: 'error', message: 'Could not confirm your signup. Please retry; the same submission will not create a duplicate.' }, 503);
    }
  };
}
