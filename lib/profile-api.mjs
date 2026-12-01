// Member profile photo, public-roster opt-in, and the public roster/photo endpoints.
// Routes are mounted by lib/account-api.mjs under /api/account?action=...
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { parseAvatar, newSlug, publicMember, sortRoster, MAX_AVATAR_BYTES } from './profile.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request, limit = 140000) {
  try { const raw = await request.text(); return raw.length > limit ? null : JSON.parse(raw); } catch { return {}; }
}

// The signed-in member's own profile settings.
async function profile(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const r = (await sqlc()`SELECT show_public, (avatar IS NOT NULL) AS has_avatar, badge_verified_at FROM roster_signups WHERE id = ${me.member_id}`)[0] || {};
  return reply({ status: 'ok', name: me.full_name, captain: me.captain_active === true, badass: Boolean(r.badge_verified_at), showPublic: r.show_public === true, hasPhoto: r.has_avatar === true });
}

async function avatarSave(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const body = await readBody(request);
  if (body === null) return reply({ status: 'error', message: 'That photo is too large. Try a smaller one.' }, 413);
  const img = parseAvatar(body.image);
  if (!img) return reply({ status: 'error', message: `Use a JPEG, PNG or WebP photo under ${MAX_AVATAR_BYTES / 1024} KB.` }, 400);
  await sqlc()`UPDATE roster_signups SET avatar = ${img.buf}, avatar_type = ${img.type}, avatar_updated_at = now() WHERE id = ${me.member_id}`;
  // Random id so photos shown to members are not reachable by member number.
  for (let i = 0; i < 3; i++) {
    try { await sqlc()`UPDATE roster_signups SET public_slug = ${newSlug()} WHERE id = ${me.member_id} AND public_slug IS NULL`; break; } catch { /* slug collision: retry */ }
  }
  return reply({ status: 'ok' });
}

async function avatarRemove(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  await sqlc()`UPDATE roster_signups SET avatar = NULL, avatar_type = NULL, avatar_updated_at = now() WHERE id = ${me.member_id}`;
  return reply({ status: 'ok' });
}

// Opt in or out of the public roster. Off by default; nothing is public until the member turns it on.
async function setPublic(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const body = await readBody(request, 2000);
  const show = body?.show === true;
  const sql = sqlc();
  await sql`UPDATE roster_signups SET show_public = ${show} WHERE id = ${me.member_id}`;
  if (show) {
    // Random public id so photos can't be enumerated by member number.
    for (let i = 0; i < 3; i++) {
      try { await sql`UPDATE roster_signups SET public_slug = ${newSlug()} WHERE id = ${me.member_id} AND public_slug IS NULL`; break; } catch { /* slug collision: retry */ }
    }
  }
  return reply({ status: 'ok', showPublic: show });
}

function photoResponse(row, cache) {
  if (!row?.avatar) return new Response(null, { status: 404 });
  return new Response(row.avatar, { headers: { 'Content-Type': row.avatar_type || 'image/jpeg', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}

// Photo bytes. ?me=1 returns the signed-in member's own; ?s=<slug> only for members on the public roster.
async function avatar(request) {
  const url = new URL(request.url);
  const sql = sqlc();
  let row;
  if (url.searchParams.get('me') === '1') {
    const me = await currentMember(request);
    if (!me) return new Response(null, { status: 401 });
    row = (await sql`SELECT avatar, avatar_type, avatar_updated_at FROM roster_signups WHERE id = ${me.member_id}`)[0];
  } else if (url.searchParams.get('m') === '1') {
    // Members-only view: any signed-in paid member can see another member's photo (game lists), never the public.
    const me = await currentMember(request);
    if (!me) return new Response(null, { status: 401 });
    const slug = (url.searchParams.get('s') || '').slice(0, 40);
    if (!slug) return new Response(null, { status: 404 });
    row = (await sql`SELECT avatar, avatar_type, avatar_updated_at FROM roster_signups WHERE public_slug = ${slug} AND payment_status = 'paid'`)[0];
    if (row) return photoResponse(row, 'private, max-age=300');
  } else {
    const slug = (url.searchParams.get('s') || '').slice(0, 40);
    if (!slug) return new Response(null, { status: 404 });
    row = (await sql`SELECT avatar, avatar_type, avatar_updated_at FROM roster_signups WHERE public_slug = ${slug} AND show_public = true AND payment_status = 'paid'`)[0];
  }
  return photoResponse(row, url.searchParams.get('me') === '1' ? 'private, no-store' : 'public, max-age=300');
}

// Public roster: only paid members who opted in. First name + last initial, flags, and a photo link.
async function roster() {
  const rows = await sqlc()`SELECT full_name, public_slug, captain_active, badge_verified_at, (avatar IS NOT NULL) AS has_avatar
    FROM roster_signups WHERE show_public = true AND payment_status = 'paid' AND public_slug IS NOT NULL LIMIT 500`;
  return new Response(JSON.stringify({ members: sortRoster(rows.map(publicMember)) }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
}

export const profileRoutes = {
  profile: ['GET', profile], 'avatar-save': ['POST', avatarSave], 'avatar-remove': ['POST', avatarRemove],
  'profile-public': ['POST', setPublic], avatar: ['GET', avatar], roster: ['GET', roster],
};
